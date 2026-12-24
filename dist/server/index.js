"use strict";
const crypto = require("node:crypto");
const utils = require("@strapi/utils");
const zod = require("zod");
const axios = require("axios");
const Mux = require("@mux/mux-node");
const _interopDefault = (e) => e && e.__esModule ? e : { default: e };
const crypto__default = /* @__PURE__ */ _interopDefault(crypto);
const axios__default = /* @__PURE__ */ _interopDefault(axios);
const Mux__default = /* @__PURE__ */ _interopDefault(Mux);
const PLUGIN_NAME = "mux-video-uploader";
const pluginId$1 = "mux-video-uploader";
const ASSET_MODEL = `plugin::${pluginId$1}.mux-asset`;
const TEXT_TRACK_MODEL = `plugin::${pluginId$1}.mux-text-track`;
const TEXT_TRACK_PASSTHROUGH_PREFIX = "mtt:";
const STALE_TEXT_TRACK_AGE_MS = 24 * 60 * 60 * 1e3;
const TEMPORARY_ONLY = { track_id: { $null: true }, asset_id: { $null: true } };
const storedTextTrackIdFromPassthrough = (passthrough) => {
  if (typeof passthrough !== "string" || !passthrough.startsWith(TEXT_TRACK_PASSTHROUGH_PREFIX)) return void 0;
  const raw = passthrough.slice(TEXT_TRACK_PASSTHROUGH_PREFIX.length);
  return /^\d{1,15}$/.test(raw) ? Number(raw) : void 0;
};
const deleteConfirmedTextTrack = async (data) => {
  const id = storedTextTrackIdFromPassthrough(data?.passthrough);
  if (id === void 0) return false;
  try {
    const { count: count2 } = await strapi.db.query(TEXT_TRACK_MODEL).deleteMany({ where: { id, ...TEMPORARY_ONLY } });
    return count2 > 0;
  } catch (error) {
    strapi.log.warn(`[mux-video-uploader] text track ${id}: temporary row not deleted (${error.message})`);
    return false;
  }
};
const purgeStaleTextTracks = async (nowMs = Date.now()) => {
  const { count: count2 } = await strapi.db.query(TEXT_TRACK_MODEL).deleteMany({
    where: { ...TEMPORARY_ONLY, createdAt: { $lt: new Date(nowMs - STALE_TEXT_TRACK_AGE_MS) } }
  });
  return count2;
};
const bootstrap = async ({ strapi: strapi2 }) => {
  if (Object.keys(strapi2.plugins).indexOf("users-permissions") === -1) {
    throw new Error("The users-permissions plugin is required in order to use the Mux Video Uploader");
  }
  const actions = [
    // App
    {
      section: "plugins",
      displayName: "Read",
      uid: "read",
      pluginName: PLUGIN_NAME
    },
    {
      section: "plugins",
      displayName: "Create",
      uid: "create",
      pluginName: PLUGIN_NAME
    },
    {
      section: "plugins",
      displayName: "Update",
      uid: "update",
      pluginName: PLUGIN_NAME
    },
    {
      section: "plugins",
      displayName: "Delete",
      uid: "delete",
      pluginName: PLUGIN_NAME
    },
    // Settings
    {
      section: "plugins",
      displayName: "Read",
      subCategory: "settings",
      uid: "settings.read",
      pluginName: PLUGIN_NAME
    },
    {
      section: "plugins",
      displayName: "Update",
      subCategory: "settings",
      uid: "settings.update",
      pluginName: PLUGIN_NAME
    }
  ];
  try {
    const purged = await purgeStaleTextTracks();
    if (purged > 0) {
      strapi2.log.info(`[mux-video-uploader] text tracks: removed ${purged} temporary subtitle rows older than 24 h`);
    }
  } catch (error) {
    strapi2.log.warn(`[mux-video-uploader] text tracks: cleanup failed (${error.message})`);
  }
  await strapi2.admin.services.permission.actionProvider.registerMany(actions);
};
const destroy = ({ strapi: strapi2 }) => {
};
const register = ({ strapi: strapi2 }) => {
};
const getConfig = async () => await strapi.config.get(`plugin::${PLUGIN_NAME}`);
const DEFAULT_TOLERANCE_SECONDS = 300;
const parseSigningSecrets = (value) => typeof value === "string" ? value.split(",").map((secret) => secret.trim()).filter(Boolean) : [];
const toRawBodyString = (raw) => {
  if (typeof raw === "string") return raw;
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  return null;
};
const parseSignatureHeader = (header) => {
  const raw = Array.isArray(header) ? header.length === 1 ? header[0] : null : header;
  if (typeof raw !== "string" || raw === "") return null;
  let timestamp = null;
  const signatures = [];
  for (const part of raw.split(",")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t" && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === "v1" && /^[a-f0-9]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
};
const computeSignature = (secret, timestamp, rawBody) => crypto__default.default.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
const safeEqualHex = (left, right) => {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && crypto__default.default.timingSafeEqual(a, b);
};
const verifyMuxWebhookSignature = ({
  rawBody,
  header,
  secrets,
  nowSeconds = Math.floor(Date.now() / 1e3),
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS
}) => {
  if (secrets.length === 0) return { valid: false, reason: "missing_secret" };
  if (header === void 0 || header === null || header === "") return { valid: false, reason: "missing_header" };
  const parsed = parseSignatureHeader(header);
  if (!parsed) return { valid: false, reason: "malformed_header" };
  if (typeof rawBody !== "string" || rawBody === "") return { valid: false, reason: "missing_raw_body" };
  if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) {
    return { valid: false, reason: "timestamp_out_of_tolerance" };
  }
  let matchedIndex = -1;
  secrets.forEach((secret, index2) => {
    const expected = computeSignature(secret, parsed.timestamp, rawBody);
    for (const signature of parsed.signatures) {
      if (safeEqualHex(expected, signature) && matchedIndex === -1) matchedIndex = index2;
    }
  });
  return matchedIndex >= 0 ? { valid: true, matchedIndex } : { valid: false, reason: "signature_mismatch" };
};
const DEFAULT_ACCOUNT = "DEFAULT";
const ACCOUNT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$|^creator:[a-z0-9]{1,64}$/;
class AccountNotConfiguredError extends Error {
  constructor(account) {
    super("Mux account not configured");
    this.code = "mux_account_not_configured";
    this.name = "AccountNotConfiguredError";
    this.account = isValidAccountKey(account) ? account : null;
  }
}
const isValidAccountKey = (key) => typeof key === "string" && ACCOUNT_KEY_PATTERN.test(key);
const isPlainObject$1 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isUsable = (entry) => isPlainObject$1(entry) && typeof entry.accessTokenId === "string" && entry.accessTokenId !== "" && typeof entry.secretKey === "string" && entry.secretKey !== "";
const pickCredentials = (entry) => ({
  accessTokenId: entry.accessTokenId,
  secretKey: entry.secretKey,
  playbackSigningId: entry.playbackSigningId,
  playbackSigningSecret: entry.playbackSigningSecret,
  webhookSigningSecret: entry.webhookSigningSecret
});
const legacyAccount = (config2) => ({
  key: DEFAULT_ACCOUNT,
  accessTokenId: config2.accessTokenId ?? "",
  secretKey: config2.secretKey ?? "",
  playbackSigningId: config2.playbackSigningId,
  playbackSigningSecret: config2.playbackSigningSecret,
  webhookSigningSecret: config2.webhookSigningSecret
});
const normaliseKey = (key) => key === void 0 || key === null || key === "" ? DEFAULT_ACCOUNT : key;
const getAccount = async (key, config2) => {
  const wanted = normaliseKey(key);
  if (!isValidAccountKey(wanted)) throw new AccountNotConfiguredError(wanted);
  const current = config2 ?? await getConfig();
  if (wanted === DEFAULT_ACCOUNT) return legacyAccount(current);
  if (typeof current.resolveAccount === "function") {
    const resolved = await current.resolveAccount(wanted);
    if (resolved !== null && resolved !== void 0) {
      if (!isUsable(resolved)) throw new AccountNotConfiguredError(wanted);
      return { key: wanted, ...pickCredentials(resolved) };
    }
  }
  const entry = isPlainObject$1(current.accounts) ? current.accounts[wanted] : void 0;
  if (!isUsable(entry)) throw new AccountNotConfiguredError(wanted);
  return { key: wanted, ...pickCredentials(entry) };
};
const accountOfAsset = (row) => {
  const value = isPlainObject$1(row) ? row.mux_account : void 0;
  return typeof value === "string" && value !== "" ? value : DEFAULT_ACCOUNT;
};
const hasAccountAttribute = () => {
  try {
    const attributes = strapi.contentType?.(ASSET_MODEL)?.attributes;
    return Boolean(attributes && attributes.mux_account);
  } catch {
    return false;
  }
};
const accountFilter = (account) => {
  if (!hasAccountAttribute()) return account === DEFAULT_ACCOUNT ? {} : null;
  if (account === DEFAULT_ACCOUNT) {
    return { $or: [{ mux_account: { $null: true } }, { mux_account: { $eq: DEFAULT_ACCOUNT } }] };
  }
  return { mux_account: { $eq: account } };
};
const accountRowData = (account) => account !== DEFAULT_ACCOUNT && hasAccountAttribute() ? { mux_account: account } : {};
const webhookSecretsByAccount = (config2) => {
  const entries = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (secret, account) => {
    if (seen.has(secret)) return;
    seen.add(secret);
    entries.push({ secret, account });
  };
  if (isPlainObject$1(config2.accounts)) {
    for (const [key, entry] of Object.entries(config2.accounts)) {
      if (!isValidAccountKey(key) || key === DEFAULT_ACCOUNT || !isPlainObject$1(entry)) continue;
      for (const secret of parseSigningSecrets(entry.webhookSigningSecret)) add(secret, key);
    }
  }
  for (const secret of parseSigningSecrets(config2.webhookSigningSecret)) add(secret, DEFAULT_ACCOUNT);
  return entries;
};
const validateAccountsConfig = (config2) => {
  if (config2.resolveAccount !== void 0 && config2.resolveAccount !== null && typeof config2.resolveAccount !== "function") {
    throw new Error("mux-video-uploader: resolveAccount must be an async function (key) => credentials | null");
  }
  if (config2.accounts === void 0 || config2.accounts === null) return;
  if (!isPlainObject$1(config2.accounts)) {
    throw new Error("mux-video-uploader: accounts must be an object { KEY: { accessTokenId, secretKey, … } }");
  }
  const problems = [];
  for (const [key, entry] of Object.entries(config2.accounts)) {
    if (key === DEFAULT_ACCOUNT) {
      problems.push("accounts.DEFAULT (DEFAULT is configured by the top-level fields)");
      continue;
    }
    if (!isValidAccountKey(key)) {
      problems.push(`accounts key "${String(key).slice(0, 80)}" (expected ${ACCOUNT_KEY_PATTERN})`);
      continue;
    }
    if (!isPlainObject$1(entry)) {
      problems.push(`accounts.${key} (not an object)`);
      continue;
    }
    const missing = ["accessTokenId", "secretKey"].filter(
      (field) => typeof entry[field] !== "string" || entry[field] === ""
    );
    if (missing.length > 0) problems.push(`accounts.${key}: ${missing.join(", ")}`);
  }
  if (problems.length > 0) {
    throw new Error(`mux-video-uploader: invalid accounts config — ${problems.join("; ")}`);
  }
};
const config = {
  default: {
    accessTokenId: "",
    secretKey: "",
    webhookSigningSecret: "",
    webhookSignatureMode: "enforce",
    playbackSigningId: "",
    playbackSigningSecret: "",
    uploadCorsOrigins: "",
    publicReadsRequireVerified: true,
    textTrackSigningSecret: "",
    // Several Mux accounts (v3.6.0): further accounts by key; DEFAULT is the fields above
    accounts: {},
    // Optional async (key) => credentials | null, asked before `accounts` (e.g. creator-owned accounts)
    resolveAccount: void 0
  },
  validator(config2) {
    const missingConfigs = [];
    if (!config2.accessTokenId) {
      missingConfigs.push("accessTokenId");
    }
    if (!config2.secretKey) {
      missingConfigs.push("secretKey");
    }
    if (missingConfigs.length > 0) {
      throw new Error(
        `Please remember to set up the file based config for your plugin.  Refer to the "Configuration" of the README for this plugin for additional details.  Configs missing: ${missingConfigs.join(", ")}`
      );
    }
    validateAccountsConfig(config2);
  }
};
const muxAsset$1 = {
  kind: "collectionType",
  collectionName: "muxassets",
  info: {
    description: "Represents a Mux Asset item, including upload and playback details",
    displayName: "Mux Asset",
    singularName: "mux-asset",
    pluralName: "mux-assets"
  },
  pluginOptions: {
    "content-manager": {
      visible: true
    },
    "content-type-builder": {
      visible: true
    }
  },
  options: {
    draftAndPublish: false
  },
  attributes: {
    title: {
      type: "string",
      private: false,
      required: true,
      maxLength: 255,
      minLength: 3,
      configurable: true
    },
    upload_id: {
      type: "string",
      required: false,
      maxLength: 255
    },
    asset_id: {
      type: "string",
      required: false,
      maxLength: 255
    },
    playback_id: {
      type: "string",
      required: false,
      maxLength: 255
    },
    signed: {
      type: "boolean",
      default: false,
      required: true
    },
    error_message: {
      type: "string",
      required: false,
      maxLength: 255
    },
    isReady: {
      type: "boolean",
      default: false,
      required: false
    },
    duration: {
      type: "decimal",
      required: false
    },
    aspect_ratio: {
      type: "string",
      required: false
    },
    asset_data: {
      type: "json"
    }
  }
};
const muxTextTrack = {
  kind: "collectionType",
  collectionName: "muxtexttracks",
  info: {
    description: "Temporary storage for user-defined subtitles & captions sent to Mux during video uploads",
    displayName: "Mux Text Track",
    singularName: "mux-text-track",
    pluralName: "mux-text-tracks"
  },
  pluginOptions: {
    "content-manager": {
      visible: false
    },
    "content-type-builder": {
      visible: false
    }
  },
  options: {
    draftAndPublish: false
  },
  attributes: {
    name: {
      type: "string",
      private: false,
      required: true
    },
    language_code: {
      type: "string",
      private: false,
      required: true
    },
    closed_captions: {
      type: "boolean",
      private: false,
      required: true
    },
    file: {
      type: "json",
      private: false,
      required: true
    },
    track_id: {
      type: "string",
      private: false,
      required: false
    },
    asset_id: {
      type: "string",
      private: false,
      required: false
    }
  }
};
const contentTypes = {
  "mux-asset": { schema: muxAsset$1 },
  "mux-text-track": { schema: muxTextTrack }
};
const getService = (name) => {
  return strapi.plugin(PLUGIN_NAME).service(name);
};
const CONTENT_RELATIONS = ["lesson", "course", "playlist"];
const OWNER_RELATIONS = [...CONTENT_RELATIONS, "profile"];
const SECURITY_FIELDS = ["documentId", "visibility", "blocked", "verified"];
const PUBLIC_ASSET_FIELDS = [
  "id",
  "documentId",
  "title",
  "playback_id",
  "signed",
  "isReady",
  "duration",
  "aspect_ratio",
  "chapters"
];
const HIDDEN_KEYS = ["uploader_user_id", "createdBy", "updatedBy"];
const resolveCaller = (ctx) => {
  const state = ctx.state ?? {};
  if (state.auth?.strategy?.name === "admin") return { kind: "admin" };
  const user = state.user;
  if (user?.id && user.role?.type === "admin") return { kind: "admin" };
  if (user?.id) return { kind: "user", userId: user.id };
  return { kind: "anonymous" };
};
const hostAttributes = () => strapi.contentType(ASSET_MODEL)?.attributes ?? {};
const ownerUserIdOf = (asset) => {
  for (const relation of CONTENT_RELATIONS) {
    const userId = asset?.[relation]?.profile?.user?.id;
    if (userId) return userId;
  }
  const profileUserId = asset?.profile?.user?.id;
  if (profileUserId) return profileUserId;
  const uploader = Number(asset?.uploader_user_id);
  return Number.isInteger(uploader) && uploader > 0 ? uploader : null;
};
const ownershipFilter = (userId, attributes) => {
  const clauses = [];
  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) clauses.push({ [relation]: { profile: { user: { id: { $eq: userId } } } } });
  }
  if ("profile" in attributes) clauses.push({ profile: { user: { id: { $eq: userId } } } });
  if ("uploader_user_id" in attributes) clauses.push({ uploader_user_id: { $eq: userId } });
  return clauses.length > 0 ? { $or: clauses } : null;
};
const ownerPopulate = (attributes) => {
  const populate = {};
  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) {
      populate[relation] = { populate: { profile: { populate: { user: { select: ["id"] } } } } };
    }
  }
  if ("profile" in attributes) populate.profile = { populate: { user: { select: ["id"] } } };
  return populate;
};
const contextPopulate = (attributes) => {
  const populate = {};
  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) {
      populate[relation] = { fields: [...SECURITY_FIELDS], populate: { profile: { fields: [...SECURITY_FIELDS] } } };
    }
  }
  if ("profile" in attributes) populate.profile = { fields: [...SECURITY_FIELDS] };
  return populate;
};
const isOpen = (row) => row?.visibility === "public" && row?.blocked === false;
const isPubliclyVisible = (entity, kind, requireVerified) => {
  if (!entity || !isOpen(entity) || entity.deleted_at) return false;
  if (requireVerified && entity.verified !== true) return false;
  return kind === "profile" ? true : isOpen(entity.profile);
};
const pick = (source, keys) => {
  const result = {};
  for (const key of keys) {
    if (source && key in source) result[key] = source[key];
  }
  return result;
};
const toSecurityContext = (entity) => ({
  ...pick(entity, SECURITY_FIELDS),
  ...entity?.profile ? { profile: pick(entity.profile, SECURITY_FIELDS) } : {}
});
const toPublicAsset = (asset, context) => ({
  ...pick(asset, PUBLIC_ASSET_FIELDS),
  ...context
});
const toOwnerAsset = (asset) => {
  const result = { ...asset };
  for (const key of HIDDEN_KEYS) delete result[key];
  return result;
};
const toOwnerRow = (asset) => {
  const result = toOwnerAsset(asset);
  for (const relation of OWNER_RELATIONS) delete result[relation];
  return result;
};
const resolvePublicContext = async (assetDocumentId, attributes, requireVerified) => {
  const context = {};
  for (const relation of OWNER_RELATIONS) {
    if (!(relation in attributes)) continue;
    const isProfile = relation === "profile";
    try {
      const entity = await strapi.documents(`api::${relation}.${relation}`).findFirst({
        status: "published",
        filters: { mux_asset: { documentId: { $eq: assetDocumentId } } },
        fields: [...SECURITY_FIELDS, "deleted_at"],
        ...isProfile ? {} : { populate: { profile: { fields: [...SECURITY_FIELDS] } } }
      });
      if (isPubliclyVisible(entity, isProfile ? "profile" : "content", requireVerified)) {
        context[relation] = toSecurityContext(entity);
      }
    } catch (error) {
      strapi.log.warn(`[mux-video-uploader] public visibility lookup failed for ${relation}`);
    }
  }
  return context;
};
const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 1e3;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SORTABLE = ["createdAt", "updatedAt", "title", "id"];
const isValidMuxId = (value) => typeof value === "string" && ID_PATTERN.test(value);
const toWholeNumber = (value) => {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? value : null;
  return typeof value === "string" && /^\d{1,7}$/.test(value) ? Number(value) : null;
};
const parseListWindow = (query) => {
  const pagination = query?.pagination && typeof query.pagination === "object" ? query.pagination : {};
  const requested = toWholeNumber(pagination.pageSize) ?? toWholeNumber(pagination.limit) ?? toWholeNumber(query?.limit) ?? DEFAULT_PAGE_SIZE;
  const limit = Math.min(Math.max(requested, 1), MAX_PAGE_SIZE);
  const page = toWholeNumber(pagination.page);
  const start = page && page > 0 ? (page - 1) * limit : toWholeNumber(pagination.start) ?? toWholeNumber(query?.start) ?? 0;
  return { start, limit };
};
const exactPlaybackId = (query) => {
  const filter = query?.filters?.playback_id;
  const value = typeof filter === "string" ? filter : filter && typeof filter === "object" ? filter.$eq : null;
  return isValidMuxId(value) ? value : null;
};
const parseSort = (query) => {
  const fallback = { createdAt: "desc" };
  if (typeof query?.sort !== "string") return fallback;
  const [field, direction] = query.sort.split(":");
  if (!SORTABLE.includes(field)) return fallback;
  const order = (direction ?? (typeof query.order === "string" ? query.order : "desc")).toLowerCase();
  return { [field]: order === "asc" ? "asc" : "desc" };
};
const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const pickCreateData = (body) => {
  const source = isPlainObject(body) ? body : {};
  const payload = isPlainObject(source.data) ? source.data : source;
  const data = {};
  if (payload.title !== void 0 && payload.title !== null) {
    data.title = typeof payload.title === "string" ? payload.title.trim() : payload.title;
  }
  if (payload.upload_id !== void 0 && payload.upload_id !== null) data.upload_id = payload.upload_id;
  return data;
};
const UNTITLED_ASSET_TITLE = "Untitled upload";
const isValidAssetTitle = (title) => title === void 0 || title === null || typeof title === "string" && title.length <= 255;
const resolveAssetTitle = (title) => {
  const text = typeof title === "string" ? title.trim() : "";
  return text.length >= 3 ? text : UNTITLED_ASSET_TITLE;
};
const resolveTitleUpdate = (title) => {
  if (title === void 0 || title === null || title === "") return { ok: true, title: null };
  if (typeof title !== "string") return { ok: false };
  const text = title.trim();
  return text.length >= 3 && text.length <= 255 ? { ok: true, title: text } : { ok: false };
};
const isValidUploadId = (value) => isValidMuxId(value);
const isUploader = (row, userId) => {
  const stamped = Number(row?.uploader_user_id);
  return Number.isInteger(stamped) && stamped > 0 && stamped === userId;
};
const toValidationDetails = (part, error) => ({
  errors: (error?.issues ?? []).map((issue) => ({
    path: [part, ...issue.path].join("."),
    code: issue.code
  }))
});
const requestValidationError = (part, error) => new utils.errors.ValidationError(`Invalid request ${part}`, toValidationDetails(part, error));
const GENERIC_ERROR_BODY = {
  data: null,
  error: { status: 500, name: "InternalServerError", message: "Internal Server Error" }
};
const isClientError = (error) => error instanceof utils.errors.ApplicationError || error?.expose === true;
const withSafeErrors = (name, handler) => async (ctx) => {
  try {
    return await handler(ctx);
  } catch (error) {
    if (isClientError(error)) throw error;
    strapi.log.error(`[mux-video-uploader] ${name} failed`, error);
    ctx.status = 500;
    ctx.body = GENERIC_ERROR_BODY;
    return void 0;
  }
};
const MUX_UPLOAD_FAILED_BODY = {
  data: null,
  error: {
    status: 502,
    name: "BadGatewayError",
    message: "Video upload service unavailable",
    details: { code: "mux_upload_failed" }
  }
};
class MuxUploadError extends Error {
  constructor(cause) {
    super("Mux upload failed");
    this.cause = cause;
    this.name = "MuxUploadError";
  }
}
const callMux = async (call) => {
  try {
    return await call();
  } catch (error) {
    if (error instanceof utils.errors.ApplicationError || error instanceof AccountNotConfiguredError) throw error;
    throw new MuxUploadError(error);
  }
};
const MUX_ACCOUNT_NOT_CONFIGURED_BODY = {
  data: null,
  error: {
    status: 503,
    name: "ServiceUnavailableError",
    message: "Video upload service unavailable",
    details: { code: "mux_account_not_configured" }
  }
};
const withUploadErrors = (name, handler) => withSafeErrors(name, async (ctx) => {
  try {
    return await handler(ctx);
  } catch (error) {
    if (error instanceof AccountNotConfiguredError) {
      strapi.log.error(
        `[mux-video-uploader] ${name}: account ${error.account ?? "(invalid)"} is not configured — answering 503`
      );
      ctx.status = 503;
      ctx.body = MUX_ACCOUNT_NOT_CONFIGURED_BODY;
      return void 0;
    }
    if (!(error instanceof MuxUploadError)) throw error;
    const cause = error.cause;
    const status = cause?.status ?? cause?.statusCode ?? "none";
    strapi.log.warn(
      `[mux-video-uploader] ${name} failed (${cause?.name ?? "Error"}, upstream status ${status}) — answering 502`
    );
    ctx.status = 502;
    ctx.body = MUX_UPLOAD_FAILED_BODY;
    return void 0;
  }
});
class MuxAssetNotFoundError extends Error {
  constructor() {
    super("Unable to resolve mux-asset");
    this.name = "MuxAssetNotFoundError";
  }
}
const isMuxAssetNotFound = (error) => error instanceof MuxAssetNotFoundError;
const resolveMuxAsset = async (filters, account) => {
  let scoped = filters;
  if (account !== void 0) {
    const scope = accountFilter(account);
    if (scope === null) throw new MuxAssetNotFoundError();
    if (Object.keys(scope).length > 0) scoped = { $and: [filters, scope] };
  }
  const muxAssets = await strapi.db.query(ASSET_MODEL).findMany({
    filters: scoped
  });
  const asset = muxAssets ? Array.isArray(muxAssets) ? muxAssets[0] : muxAssets : void 0;
  if (!asset) throw new MuxAssetNotFoundError();
  return asset;
};
const queryAsset = async (model = ASSET_MODEL, id, action, opts = {}) => {
  if (/^\d+$/.test(String(id))) {
    return strapi.db.query(model)[action]({ where: { id: +id }, ...opts });
  }
  try {
    const docs = strapi.documents(model);
    return await {
      findOne: () => docs.findOne({ documentId: String(id), ...opts }),
      delete: () => docs.delete({ documentId: String(id) }),
      update: () => docs.update({ documentId: String(id), ...opts })
    }[action]();
  } catch {
    return strapi.db.query(model)[action]({ where: { document_id: id }, ...opts });
  }
};
const SUPPORTED_MUX_LANGUAGES = [
  { label: "English", code: "en", state: "Stable" },
  { label: "Spanish", code: "es", state: "Stable" },
  { label: "Italian", code: "it", state: "Stable" },
  { label: "Portuguese", code: "pt", state: "Stable" },
  { label: "German", code: "de", state: "Stable" },
  { label: "French", code: "fr", state: "Stable" },
  { label: "Polish", code: "pl", state: "Beta" },
  { label: "Russian", code: "ru", state: "Beta" },
  { label: "Dutch", code: "nl", state: "Beta" },
  { label: "Catalan", code: "ca", state: "Beta" },
  { label: "Turkish", code: "tr", state: "Beta" },
  { label: "Swedish", code: "sv", state: "Beta" },
  { label: "Ukrainian", code: "uk", state: "Beta" },
  { label: "Norwegian", code: "no", state: "Beta" },
  { label: "Finnish", code: "fi", state: "Beta" },
  { label: "Slovak", code: "sk", state: "Beta" },
  { label: "Greek", code: "el", state: "Beta" },
  { label: "Czech", code: "cs", state: "Beta" },
  { label: "Croatian", code: "hr", state: "Beta" },
  { label: "Danish", code: "da", state: "Beta" },
  { label: "Romanian", code: "ro", state: "Beta" },
  { label: "Bulgarian", code: "bg", state: "Beta" }
];
const SUPPORTED_MUX_LANGUAGES_VALUES = SUPPORTED_MUX_LANGUAGES.map((l) => l.code);
const TextTrackFile = zod.z.object({
  contents: zod.z.string(),
  type: zod.z.string(),
  name: zod.z.string(),
  size: zod.z.number()
});
const CustomTextTrack = zod.z.object({
  file: TextTrackFile,
  name: zod.z.string(),
  language_code: zod.z.string(),
  closed_captions: zod.z.boolean().default(false),
  stored_track: zod.z.custom((value) => typeof value === "object" && value && "id" in value).optional()
});
const UploadConfig = zod.z.object({
  /**
   * Enable static renditions by setting this to 'standard'. Can be overwritten on a per-asset basis.
   * @see {@link https://docs.mux.com/guides/video/enable-static-mp4-renditions#why-enable-mp4-support}
   * @defaultValue 'none'
   */
  mp4_support: zod.z.enum(["none", "standard"]).default("none"),
  /**
   * Static renditions configuration using the new API (replaces mp4_support)
   * @see {@link https://docs.mux.com/guides/enable-static-mp4-renditions}
   */
  static_renditions: zod.z.array(
    zod.z.object({
      resolution: zod.z.enum(["highest", "audio-only"])
    })
  ).optional(),
  /**
   * Max resolution tier can be used to control the maximum resolution_tier your asset is encoded, stored, and streamed at.
   * @see {@link https://docs.mux.com/guides/stream-videos-in-4k}
   * @defaultValue '1080p'
   */
  max_resolution_tier: zod.z.enum(["2160p", "1440p", "1080p"]).default("1080p"),
  /**
   * The video quality informs the cost, quality, and available platform features for the asset.
   * @see {@link https://docs.mux.com/guides/use-video-quality-levels}
   * @defaultValue 'plus'
   */
  // Fork deviation from upstream #99: default stays 'plus' — 'basic' silently disables
  // MP4/static renditions for any caller that omits the field
  video_quality: zod.z.enum(["basic", "plus", "premium"]).default("plus"),
  /**
   * Whether or not to use signed URLs, making the asset private
   * @see {@link https://docs.mux.com/guides/use-encoding-tiers}
   * @defaultValue 'false'
   */
  signed: zod.z.boolean().default(false),
  autogenerated_captions_languages: zod.z.array(
    zod.z.object({
      code: zod.z.enum(SUPPORTED_MUX_LANGUAGES_VALUES),
      isSourceLanguage: zod.z.boolean().default(false)
    })
  ).optional(),
  custom_text_tracks: zod.z.array(CustomTextTrack).optional(),
  upload_type: zod.z.enum(["file", "url"]).default("file")
}).transform((v) => {
  if (v.video_quality === "basic") {
    return {
      ...v,
      max_resolution_tier: "1080p",
      mp4_support: "none",
      static_renditions: void 0
      // Basic quality doesn't support static renditions
    };
  }
  return v;
});
zod.z.object({ title: zod.z.string().min(1) }).and(
  zod.z.discriminatedUnion("upload_type", [
    zod.z.object({ upload_type: zod.z.literal("file"), file: zod.z.custom((value) => value instanceof File) }),
    zod.z.object({ upload_type: zod.z.literal("url"), url: zod.z.string().url() })
  ])
).and(UploadConfig);
const UploadDataWithoutFile = zod.z.object({ title: zod.z.string().max(255).optional() }).and(
  zod.z.discriminatedUnion("upload_type", [
    zod.z.object({ upload_type: zod.z.literal("file") }),
    zod.z.object({ upload_type: zod.z.literal("url"), url: zod.z.string().url() })
  ])
).and(UploadConfig);
function uploadConfigToNewAssetInput(config2, storedTextTracks = [], url) {
  const inputs = [];
  const base = {};
  if (config2.upload_type === "url") {
    base.url = url;
  }
  if (config2.autogenerated_captions_languages) {
    base.generated_subtitles = config2.autogenerated_captions_languages.map((language) => {
      const label = SUPPORTED_MUX_LANGUAGES.find((l) => l.code === language.code)?.label || language.code;
      return {
        language_code: language.code,
        name: language.isSourceLanguage ? `${label} (CC)` : label,
        type: "text",
        text_type: "subtitles",
        closed_captions: true
      };
    });
  }
  if (Object.keys(base).length > 0) {
    inputs.push(base);
  }
  if (storedTextTracks.length > 0) {
    inputs.push(...storedTextTracks.map(storedTextTrackToMuxTrack));
  }
  return inputs.length > 0 ? inputs : void 0;
}
const pluginId = "mux-video-uploader";
async function storeTextTracks(custom_text_tracks) {
  return await Promise.all(
    custom_text_tracks.map(async (track) => {
      const { id } = await strapi.entityService.create(TEXT_TRACK_MODEL, { data: track });
      const { expires, signature } = await getService("mux").signTextTrack(id);
      return { ...track, id, expires, signature };
    })
  );
}
function storedTextTrackToMuxTrack(track) {
  return {
    type: "text",
    text_type: "subtitles",
    closed_captions: track.closed_captions,
    language_code: track.language_code,
    name: track.closed_captions ? `${track.name} (CC)` : track.name,
    passthrough: `${TEXT_TRACK_PASSTHROUGH_PREFIX}${track.id}`,
    url: getStrapiTextTrackUrl(track)
  };
}
const BACKEND_URI = strapi.config?.server.url;
function getStrapiTextTrackUrl(track) {
  const url = `${BACKEND_URI}/${pluginId}/mux-text-tracks/${track.id}`;
  if (!track.expires || !track.signature) return url;
  return `${url}?expires=${track.expires}&signature=${track.signature}`;
}
function getMuxTextTrackUrl({
  playback_id,
  track,
  signedToken
}) {
  return `https://stream.mux.com/${playback_id}/text/${track.id}.vtt${signedToken ? `?token=${signedToken}` : ""}`;
}
async function updateTextTracks(muxAsset2, newTracks) {
  if (!newTracks || !muxAsset2.asset_id || !muxAsset2.playback_id) return void 0;
  const { asset_id, playback_id } = muxAsset2;
  const account = accountOfAsset(muxAsset2);
  const { token } = await (async () => {
    if (!muxAsset2.signed) return { token: void 0 };
    return getService("mux").signPlaybackId(playback_id, "video", account);
  })();
  const existingTracks = muxAsset2.asset_data?.tracks || [];
  const removedTracks = existingTracks.filter(
    (track) => track.type === "text" && track.text_type === "subtitles" && !newTracks.find((t) => t.stored_track?.id === track.id)
  ) || [];
  const addedTracks = newTracks.filter((track) => !existingTracks.find((t) => t.id === track.stored_track?.id));
  const updatedTracks = newTracks.flatMap((track) => {
    const existingTrack = existingTracks.find(
      (t) => t.id === track.stored_track?.id && t.type === "text" && t.text_type === "subtitles"
    );
    if (!existingTrack) return [];
    const isDifferent = [
      existingTrack.language_code !== track.language_code,
      existingTrack.name !== track.name,
      // Ignore closed_captions for generated captions/subtitles
      existingTrack.text_source !== "generated_vod" && existingTrack.closed_captions !== track.closed_captions,
      track.file?.contents
    ].some(Boolean);
    if (!isDifferent) return [];
    return {
      track,
      prevId: existingTrack.id
    };
  });
  const alreadyInMuxWithoutFile = await Promise.all(
    updatedTracks.flatMap((t) => {
      const track_id = t.track.stored_track?.id;
      if (t.track.file || !track_id) return [];
      return new Promise(async (resolve, reject) => {
        try {
          const muxTrackRes = await fetch(
            getMuxTextTrackUrl({ playback_id, track: { id: track_id }, signedToken: token })
          );
          if (muxTrackRes.status !== 200) throw new Error(muxTrackRes.statusText);
          const contents = await muxTrackRes.text();
          const type = muxTrackRes.headers.get("content-type") || "text/vtt";
          const contentLength = muxTrackRes.headers.get("content-length");
          const file = TextTrackFile.parse({
            contents,
            type,
            name: t.track.name,
            size: contentLength && !Number.isNaN(Number(contentLength)) ? Number(contentLength) : contents.length
          });
          resolve({
            ...t,
            track: {
              ...t.track,
              file
            }
          });
        } catch (error) {
          reject(error);
        }
      });
    })
  );
  const newStoredForDownload = await (async () => {
    try {
      return await storeTextTracks(
        [...addedTracks, ...updatedTracks.map((t) => t.track), ...alreadyInMuxWithoutFile.map((t) => t.track)].filter(
          (t) => t.file
        )
      );
    } catch (error) {
      console.error("\n\n[updateTextTracks / storeTextTracks]", error);
      throw new Error("Unable to store text tracks");
    }
  })();
  await (async () => {
    try {
      await getService("mux").deleteAssetTextTracks(
        asset_id,
        [...removedTracks.flatMap((t) => t.id || []), ...updatedTracks.flatMap((t) => t.prevId || [])],
        account
      );
    } catch (error) {
      console.error("\n\n[updateTextTracks / deleteAssetTextTracks]", error);
      throw new Error("Unable to delete text tracks in Mux");
    }
  })();
  await (async () => {
    try {
      await getService("mux").createAssetTextTracks(
        asset_id,
        newStoredForDownload.map(storedTextTrackToMuxTrack),
        account
      );
    } catch (error) {
      console.error("\n\n[updateTextTracks / createAssetTextTracks]", error);
      throw new Error("Unable to create text tracks in Mux");
    }
  })();
}
const EMPTY_LIST = { items: [], totalCount: 0 };
const adminSearch = async (ctx) => {
  const params = ctx.query;
  if (!params.sort) {
    params.sort = "createdAt";
  }
  if (!params.order) {
    params.order = "desc";
  }
  return strapi.documents(ASSET_MODEL).findMany(params);
};
const adminCount = async (ctx) => strapi.documents(ASSET_MODEL).count(ctx.query);
const sanitizeCallerFilters = async (ctx) => {
  const filters = ctx.query?.filters;
  if (!filters || typeof filters !== "object") return {};
  const contentType = strapi.contentType(ASSET_MODEL);
  const auth = ctx.state.auth;
  await strapi.contentAPI.validate.query({ filters }, contentType, { auth });
  const sanitized = await strapi.contentAPI.sanitize.query({ filters }, contentType, { auth });
  return sanitized?.filters && typeof sanitized.filters === "object" ? sanitized.filters : {};
};
const ownedFilters = async (ctx, userId) => {
  const scope = ownershipFilter(userId, hostAttributes());
  if (!scope) return null;
  const callerFilters = await sanitizeCallerFilters(ctx);
  return { $and: [scope, callerFilters].filter((clause) => Object.keys(clause).length > 0) };
};
const dedupe = (rows) => {
  const seen = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const key = row?.documentId ?? row?.id;
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
};
const findOwned = async (ctx, userId) => {
  const filters = await ownedFilters(ctx, userId);
  if (!filters) return EMPTY_LIST;
  const { start, limit } = parseListWindow(ctx.query);
  const rows = await strapi.documents(ASSET_MODEL).findMany({
    filters,
    sort: parseSort(ctx.query),
    start,
    limit,
    populate: contextPopulate(hostAttributes())
  });
  const totalCount = await strapi.documents(ASSET_MODEL).count({ filters });
  return { items: dedupe(rows).map(toOwnerAsset), totalCount };
};
const findPublicByPlaybackId = async (playbackId) => {
  const asset = await strapi.db.query(ASSET_MODEL).findOne({ where: { playback_id: playbackId }, orderBy: { id: "asc" } });
  if (!asset) return null;
  const config2 = await getConfig();
  const context = await resolvePublicContext(
    asset.documentId,
    hostAttributes(),
    config2.publicReadsRequireVerified !== false
  );
  return Object.keys(context).length > 0 ? toPublicAsset(asset, context) : null;
};
const find = async (ctx) => {
  const caller = resolveCaller(ctx);
  if (caller.kind === "admin") {
    const items = await adminSearch(ctx);
    const totalCount = await adminCount(ctx);
    return { items, totalCount };
  }
  const playbackId = exactPlaybackId(ctx.query);
  if (caller.kind === "user") {
    const owned = await findOwned(ctx, caller.userId);
    if (owned.items.length > 0 || !playbackId) return owned;
  }
  if (!playbackId) {
    ctx.unauthorized();
    return;
  }
  const item = await findPublicByPlaybackId(playbackId);
  return item ? { items: [item], totalCount: 1 } : EMPTY_LIST;
};
const count = async (ctx) => {
  const caller = resolveCaller(ctx);
  if (caller.kind === "admin") return adminCount(ctx);
  if (caller.kind === "anonymous") {
    ctx.unauthorized();
    return;
  }
  const filters = await ownedFilters(ctx, caller.userId);
  return filters ? strapi.documents(ASSET_MODEL).count({ filters }) : 0;
};
const findOwnedRow = async (userId, where) => {
  const row = await strapi.db.query(ASSET_MODEL).findOne({
    where,
    orderBy: { id: "asc" },
    populate: ownerPopulate(hostAttributes())
  });
  return row && ownerUserIdOf(row) === userId ? toOwnerRow(row) : null;
};
const ownedLookup = async (ctx, id, where, legacy) => {
  if (!isValidMuxId(id)) {
    ctx.badRequest("Invalid id");
    return;
  }
  const caller = resolveCaller(ctx);
  if (caller.kind === "admin") return legacy();
  if (caller.kind === "anonymous") {
    ctx.unauthorized();
    return;
  }
  const row = await findOwnedRow(caller.userId, where);
  if (!row) {
    ctx.notFound("mux-asset.notFound");
    return;
  }
  return row;
};
const findOne = async (ctx) => {
  const { documentId } = ctx.params;
  return ownedLookup(ctx, documentId, { documentId }, () => queryAsset(ASSET_MODEL, documentId, "findOne"));
};
const getByUploadId = async (ctx) => {
  const { uploadId } = ctx.params;
  return ownedLookup(
    ctx,
    uploadId,
    { upload_id: uploadId },
    () => strapi.db.query(ASSET_MODEL).findOne({ where: { upload_id: uploadId } })
  );
};
const getByAssetId = async (ctx) => {
  const { assetId } = ctx.params;
  return ownedLookup(
    ctx,
    assetId,
    { asset_id: assetId },
    () => strapi.db.query(ASSET_MODEL).findOne({ where: { asset_id: assetId } })
  );
};
const getByPlaybackId = async (ctx) => {
  const { playbackId } = ctx.params;
  if (!isValidMuxId(playbackId)) {
    ctx.badRequest("Invalid id");
    return;
  }
  const caller = resolveCaller(ctx);
  if (caller.kind === "admin") {
    return strapi.db.query(ASSET_MODEL).findOne({ where: { playback_id: playbackId } });
  }
  const row = (caller.kind === "user" ? await findOwnedRow(caller.userId, { playback_id: playbackId }) : null) ?? await findPublicByPlaybackId(playbackId);
  if (!row) {
    ctx.notFound("mux-asset.notFound");
    return;
  }
  return row;
};
const create = async (ctx) => {
  const caller = resolveCaller(ctx);
  if (caller.kind === "admin") {
    return strapi.documents(ASSET_MODEL).create({ data: ctx.request.body });
  }
  if (caller.kind === "anonymous") {
    ctx.unauthorized();
    return;
  }
  const data = pickCreateData(ctx.request.body);
  if (!isValidAssetTitle(data.title)) {
    ctx.badRequest("title must be a text of at most 255 characters");
    return;
  }
  data.title = resolveAssetTitle(data.title);
  if ("upload_id" in data) {
    if (!isValidUploadId(data.upload_id)) {
      ctx.badRequest("upload_id must be a Mux upload id");
      return;
    }
    const taken = await strapi.db.query(ASSET_MODEL).findOne({ where: { upload_id: data.upload_id }, select: ["id"] });
    if (taken) {
      ctx.conflict("mux-asset.uploadIdTaken");
      return;
    }
  }
  if ("uploader_user_id" in hostAttributes()) {
    data.uploader_user_id = caller.userId;
  }
  const created = await strapi.documents(ASSET_MODEL).create({ data });
  return toOwnerRow(created);
};
const update = async (ctx) => {
  const { documentId } = ctx.params;
  const caller = resolveCaller(ctx);
  if (caller.kind === "anonymous") {
    ctx.unauthorized();
    return;
  }
  if (caller.kind === "user") {
    const row = await strapi.db.query(ASSET_MODEL).findOne({ where: { documentId } });
    if (!isUploader(row, caller.userId)) {
      ctx.notFound("mux-asset.notFound");
      return;
    }
  }
  const muxAsset2 = await queryAsset(ASSET_MODEL, documentId, "findOne");
  if (!muxAsset2) {
    ctx.notFound("mux-asset.notFound");
    return;
  }
  const { title, custom_text_tracks } = ctx.request.body;
  const titleUpdate = resolveTitleUpdate(title);
  if (!titleUpdate.ok) {
    ctx.badRequest("title must be a text of 3 to 255 characters");
    return;
  }
  await updateTextTracks(muxAsset2, custom_text_tracks);
  if (titleUpdate.title !== null) {
    await queryAsset(ASSET_MODEL, documentId, "update", { data: { title: titleUpdate.title } });
  }
  return { ok: true };
};
const del = async (ctx) => {
  const { documentId } = ctx.params;
  return queryAsset(ASSET_MODEL, documentId, "delete");
};
const muxAsset = {
  // readScoped: read by the host app, which refuses asset reads when the marker is missing (#52)
  find: Object.assign(withSafeErrors("mux-asset.find", find), { readScoped: true }),
  findOne: withSafeErrors("mux-asset.findOne", findOne),
  count: withSafeErrors("mux-asset.count", count),
  create: withSafeErrors("mux-asset.create", create),
  update: withSafeErrors("mux-asset.update", update),
  del: withSafeErrors("mux-asset.del", del),
  getByUploadId: withSafeErrors("mux-asset.getByUploadId", getByUploadId),
  getByAssetId: withSafeErrors("mux-asset.getByAssetId", getByAssetId),
  getByPlaybackId: withSafeErrors("mux-asset.getByPlaybackId", getByPlaybackId)
};
const IMAGE_HOST = "https://image.mux.com";
const IMAGE_CONTENT_TYPES = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif"
};
const STORYBOARD_CONTENT_TYPES = { vtt: "text/vtt", json: "application/json" };
const PLAYBACK_PARAM = /^([a-zA-Z0-9_-]{1,128})(?:\.([a-z]{1,5}))?$/;
const seconds = (value) => /^\d{1,7}(\.\d{1,3})?$/.test(value);
const intBetween = (min, max) => (value) => /^\d{1,5}$/.test(value) && Number(value) >= min && Number(value) <= max;
const oneOf = (...allowed) => (value) => allowed.includes(value);
const TOKEN_RULE = (value) => /^[A-Za-z0-9._-]{1,4096}$/.test(value);
const THUMBNAIL_RULES = {
  token: TOKEN_RULE,
  time: seconds,
  width: intBetween(1, 4096),
  height: intBetween(1, 4096),
  rotate: oneOf("90", "180", "270"),
  fit_mode: oneOf("preserve", "stretch", "crop", "smartcrop", "pad"),
  flip_v: oneOf("true", "false"),
  flip_h: oneOf("true", "false")
};
const ANIMATED_RULES = {
  start: seconds,
  end: seconds,
  width: intBetween(1, 640),
  height: intBetween(1, 640),
  fps: intBetween(1, 30),
  token: TOKEN_RULE
};
const parsePlaybackParam = (param) => {
  if (typeof param !== "string") return null;
  const match = PLAYBACK_PARAM.exec(param);
  return match ? { playbackId: match[1], extension: match[2] } : null;
};
const pickFormat = (value, allowed, fallback) => {
  if (value === void 0) return fallback;
  return typeof value === "string" && allowed.includes(value) ? value : null;
};
const collectParams = (query, rules) => {
  const params = new URLSearchParams();
  for (const [name, rule] of Object.entries(rules)) {
    const value = query[name];
    if (value === void 0) continue;
    if (typeof value !== "string" || !rule(value)) return null;
    params.append(name, value);
  }
  return params;
};
const withQuery = (base, params) => {
  const queryString = params.toString();
  return queryString ? `${base}?${queryString}` : base;
};
const buildThumbnailRequest = (param, query) => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ["jpg", "png", "webp"], "jpg");
  const params = collectParams(query, THUMBNAIL_RULES);
  if (!parsed || parsed.extension || !format || !params) return null;
  const ordered = new URLSearchParams();
  for (const name of ["time", "width", "height", "rotate", "fit_mode", "flip_v", "flip_h", "token"]) {
    const value = params.get(name);
    if (value !== null) ordered.append(name, value);
  }
  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/thumbnail.${format}`, ordered),
    contentType: IMAGE_CONTENT_TYPES[format]
  };
};
const buildAnimatedRequest = (param, query) => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ["gif", "webp"], "gif");
  const params = collectParams(query, ANIMATED_RULES);
  if (!parsed || parsed.extension || !format || !params) return null;
  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/animated.${format}`, params),
    contentType: IMAGE_CONTENT_TYPES[format]
  };
};
const buildStoryboardRequest = (param, query) => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ["jpg", "png", "webp"], "webp");
  const tokenParams = collectParams(query, { token: TOKEN_RULE });
  if (!parsed || !format || !tokenParams) return null;
  const extension = parsed.extension ?? "vtt";
  if (!(extension in STORYBOARD_CONTENT_TYPES)) return null;
  const params = new URLSearchParams({ format });
  const token = tokenParams.get("token");
  if (token !== null) params.append("token", token);
  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/storyboard.${extension}`, params),
    contentType: STORYBOARD_CONTENT_TYPES[extension]
  };
};
const proxyMuxImage = async (ctx, request, get = axios__default.default.get) => {
  if (!request) {
    ctx.badRequest("Invalid image request");
    return;
  }
  try {
    const response = await get(request.url, { responseType: "stream", timeout: 1e4, maxRedirects: 0 });
    ctx.response.set("content-type", request.contentType);
    ctx.body = response.data;
  } catch (error) {
    const status = error?.response?.status;
    if (status === 400 || status === 404) {
      ctx.status = 404;
      ctx.body = { error: "image_not_found" };
      return;
    }
    if (status === 401 || status === 403) {
      ctx.status = 403;
      ctx.body = { error: "image_forbidden" };
      return;
    }
    strapi.log.error(`[mux-video-uploader] image proxy failed (${status ?? error?.code ?? "unknown"})`);
    ctx.status = 502;
    ctx.body = { error: "image_upstream_failed" };
  }
};
function parseRequest(ctx, bodySchema, paramsSchema, querySchema) {
  let bodyObject;
  try {
    const requestBody = ctx.request.body;
    bodyObject = requestBody && typeof requestBody === "object" ? requestBody : JSON.parse(requestBody);
  } catch (error) {
    throw requestValidationError("body");
  }
  const body = bodySchema?.safeParse(bodyObject);
  const params = paramsSchema?.safeParse(ctx.params);
  const query = querySchema?.safeParse(ctx.query);
  if (body && !body.success) throw requestValidationError("body", body.error);
  if (params && !params.success) throw requestValidationError("params", params.error);
  if (query && !query.success) throw requestValidationError("query", query.error);
  return {
    body: body?.data,
    params: params?.data,
    query: query?.data
  };
}
const normaliseOrigin = (value) => {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
};
const parseOriginList = (value) => {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const origins = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const origin = normaliseOrigin(entry);
    if (origin && !origins.includes(origin)) origins.push(origin);
  }
  return origins;
};
const resolveUploadCorsOrigin = (requestOrigin, allowed, requestHost) => {
  const origin = typeof requestOrigin === "string" ? normaliseOrigin(requestOrigin) : null;
  if (origin && allowed.includes(origin)) return origin;
  if (origin && requestHost && new URL(origin).host === requestHost.toLowerCase()) return origin;
  return allowed[0] ?? null;
};
const TEXT_TRACK_URL_TTL_SECONDS = 2 * 60 * 60;
const KEY_LABEL = "mux-text-track-url:v1";
const resolveTextTrackKey = (config2) => {
  const base = [config2?.textTrackSigningSecret, config2?.secretKey].find(
    (value) => typeof value === "string" && value.length > 0
  );
  if (!base) throw new Error("No secret configured to sign text track URLs");
  return crypto.createHmac("sha256", base).update(KEY_LABEL).digest();
};
const sign = (key, id, expires) => crypto.createHmac("sha256", key).update(`${id}.${expires}`).digest("hex");
const signTextTrack = (key, id, nowMs = Date.now()) => {
  const expires = Math.floor(nowMs / 1e3) + TEXT_TRACK_URL_TTL_SECONDS;
  return { expires, signature: sign(key, String(id), expires) };
};
const isValidTextTrackSignature = (key, id, expires, signature, nowMs = Date.now()) => {
  if (typeof expires !== "string" || !/^\d{1,12}$/.test(expires)) return false;
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expiresAt = Number(expires);
  if (expiresAt * 1e3 <= nowMs) return false;
  const expected = Buffer.from(sign(key, String(id), expiresAt), "hex");
  const given = Buffer.from(signature, "hex");
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};
const storedTrackIds = async (trackIds) => {
  const ids = trackIds.filter((id) => typeof id === "string" && id.length > 0);
  if (ids.length === 0) return /* @__PURE__ */ new Set();
  const rows = await strapi.db.query(TEXT_TRACK_MODEL).findMany({ where: { track_id: { $in: ids } }, select: ["track_id"] });
  return new Set(rows.map((row) => row.track_id).filter((id) => typeof id === "string"));
};
const processWebhookEvent = async (webhookEvent, account = DEFAULT_ACCOUNT) => {
  const { type, data } = webhookEvent;
  switch (type) {
    case "video.upload.asset_created": {
      try {
        const muxAsset2 = await resolveMuxAsset({ upload_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: { asset_id: data.asset_id }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.upload.asset_created webhook - no matching upload_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: {
              playback_id: data.playback_ids[0].id,
              duration: data.duration,
              aspect_ratio: data.aspect_ratio,
              isReady: true,
              asset_data: data
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.ready webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.updated": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: data
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.updated webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.static_renditions.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: data
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.static_renditions.ready webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.static_rendition.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.ready webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.created": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.created webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.errored webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.skipped": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.skipped webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.deleted": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.deleted webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.upload.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ upload_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: {
              error_message: `There was an unexpected error during upload`
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.upload.errored webhook - no matching upload_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset2.id,
          {
            data: {
              error_message: `${data.errors.type}: ${data.errors.messages[0] || ""}`
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.errored webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.track.ready": {
      await deleteConfirmedTextTrack(data);
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        const completeAssetData = await getService("mux").getAssetById(data.asset_id, account);
        if (completeAssetData.tracks) {
          const newTextTracks = completeAssetData.tracks.filter(
            (track) => track.type === "text" && track.text_type === "subtitles" && track.status === "ready" && track.text_source === "generated_vod"
          );
          const alreadyStored = await storedTrackIds(newTextTracks.map((track) => track.id));
          const unstoredTracks = newTextTracks.filter((track) => !alreadyStored.has(track.id));
          if (unstoredTracks.length > 0) {
            try {
              const signedToken = muxAsset2.signed ? (await getService("mux").signPlaybackId(muxAsset2.playback_id, "video", account)).token : void 0;
              const tracksToStore = await Promise.all(
                unstoredTracks.map(async (track) => {
                  try {
                    const trackUrl = getMuxTextTrackUrl({
                      playback_id: muxAsset2.playback_id,
                      track: { id: track.id },
                      signedToken
                    });
                    const response = await fetch(trackUrl);
                    if (!response.ok) {
                      throw new Error(`Failed to fetch track: ${response.statusText}`);
                    }
                    const contents = await response.text();
                    const contentLength = response.headers.get("content-length");
                    return {
                      name: track.name,
                      language_code: track.language_code,
                      closed_captions: track.closed_captions || false,
                      track_id: track.id,
                      asset_id: data.asset_id,
                      file: {
                        contents,
                        type: "text/vtt",
                        name: `${track.name}.vtt`,
                        size: contentLength ? parseInt(contentLength) : contents.length
                      }
                    };
                  } catch (fetchError) {
                    console.log(`INFO: Failed to fetch content for track ${track.id}:`, fetchError);
                    return null;
                  }
                })
              );
              const validTracks = tracksToStore.filter((track) => track !== null);
              if (validTracks.length > 0) {
                await storeTextTracks(validTracks);
              }
            } catch (trackError) {
              console.log(`INFO: Failed to store text tracks:`, trackError);
            }
          }
        }
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.track.ready webhook - no matching asset_id: ${data.asset_id}`);
        return void 0;
      }
    }
    case "video.asset.track.errored": {
      await deleteConfirmedTextTrack(data);
      return void 0;
    }
    default:
      return void 0;
  }
};
const thumbnail = async (ctx) => {
  await proxyMuxImage(ctx, buildThumbnailRequest(ctx.params.documentId, ctx.query));
};
const storyboard = async (ctx) => {
  await proxyMuxImage(ctx, buildStoryboardRequest(ctx.params.documentId, ctx.query));
};
const animated = async (ctx) => {
  await proxyMuxImage(ctx, buildAnimatedRequest(ctx.params.documentId, ctx.query));
};
async function parseUploadRequest(ctx) {
  const params = parseRequest(ctx, UploadDataWithoutFile, null, null);
  const config2 = UploadConfig.safeParse(params.body);
  if (!config2.success) {
    throw requestValidationError("body", config2.error);
  }
  const { custom_text_tracks = [] } = config2.data;
  const storedTextTracks = await storeTextTracks(custom_text_tracks);
  return {
    storedTextTracks,
    config: config2.data,
    params
  };
}
const resolveUploadAccount = async (ctx) => {
  const requested = ctx.state?.muxAccount;
  const account = await getAccount(requested === void 0 ? null : requested, await getConfig());
  return account.key;
};
const postDirectUpload = async (ctx) => {
  const account = await resolveUploadAccount(ctx);
  const { config: config2, storedTextTracks, params } = await parseUploadRequest(ctx);
  const pluginConfig = await getConfig();
  const corsOrigin = resolveUploadCorsOrigin(
    ctx.request.header.origin,
    parseOriginList(pluginConfig.uploadCorsOrigins),
    ctx.request.host
  );
  if (!corsOrigin) {
    strapi.log.error(
      "[mux-video-uploader] uploadCorsOrigins is empty and the request is not from the admin panel — refusing to create a direct upload (a wildcard cors_origin is never used)"
    );
    ctx.status = 500;
    ctx.body = {
      data: null,
      error: { status: 500, name: "ConfigurationError", message: "upload_cors_not_configured" }
    };
    return;
  }
  const result = await callMux(
    () => getService("mux").getDirectUploadUrl({
      config: config2,
      storedTextTracks,
      corsOrigin,
      account
    })
  );
  const data = {
    title: resolveAssetTitle(params.body?.title),
    upload_id: result.id,
    ...config2,
    ...accountRowData(account)
  };
  await strapi.documents(ASSET_MODEL).create({ data });
  ctx.send(result);
};
const postRemoteUpload = async (ctx) => {
  const account = await resolveUploadAccount(ctx);
  const { config: config2, storedTextTracks, params } = await parseUploadRequest(ctx);
  if (params.body?.upload_type !== "url" || !params.body.url) {
    ctx.badRequest("ValidationError", { errors: { url: ["url cannot be empty"] } });
    return;
  }
  const { url } = params.body;
  const result = await callMux(() => getService("mux").createRemoteAsset({ config: config2, storedTextTracks, url, account }));
  const data = {
    asset_id: result.id,
    title: resolveAssetTitle(params.body?.title),
    url,
    ...config2,
    ...accountRowData(account)
  };
  await strapi.documents(ASSET_MODEL).create({ data });
  ctx.send(result);
};
const deleteMuxAsset = async (ctx) => {
  const { params, query } = parseRequest(
    ctx,
    null,
    zod.z.object({ documentId: zod.z.string().or(zod.z.number()) }),
    zod.z.object({ delete_on_mux: zod.z.string().or(zod.z.boolean()).default(true) })
  );
  const muxAsset2 = await queryAsset(ASSET_MODEL, params.documentId, "findOne");
  if (!muxAsset2) {
    ctx.notFound("mux-asset.notFound");
    return;
  }
  const { asset_id, upload_id } = muxAsset2;
  const account = accountOfAsset(muxAsset2);
  const deleteRes = await queryAsset(ASSET_MODEL, params.documentId, "delete");
  if (!deleteRes) {
    ctx.send({ success: false });
    return;
  }
  const result = { success: true, deletedOnMux: false };
  if (query.delete_on_mux) {
    try {
      const assetId = asset_id !== "" ? asset_id : (await getService("mux").getAssetByUploadId(upload_id, account)).id;
      const deletedOnMux = await getService("mux").deleteAsset(assetId, account);
      result.deletedOnMux = deletedOnMux;
    } catch (err) {
    }
  }
  ctx.send(result);
};
const UNPARSED_BODY = Symbol.for("unparsedBody");
const WEBHOOK_CONFIG_FAILURES = ["missing_secret", "missing_raw_body"];
const webhookSecretsForPath = async (requested, config2) => {
  if (requested === void 0) return webhookSecretsByAccount(config2);
  let account;
  try {
    account = await getAccount(requested, config2);
  } catch (error) {
    if (error instanceof AccountNotConfiguredError) return null;
    throw error;
  }
  if (account.key === DEFAULT_ACCOUNT) {
    return webhookSecretsByAccount(config2).filter((entry) => entry.account === DEFAULT_ACCOUNT);
  }
  return parseSigningSecrets(account.webhookSigningSecret).map((secret) => ({ secret, account: account.key }));
};
const muxWebhookHandler = async (ctx) => {
  const body = ctx.request.body;
  const config2 = await getConfig();
  const mode = config2.webhookSignatureMode === "warn" ? "warn" : "enforce";
  const requested = ctx.params?.account;
  const candidates = await webhookSecretsForPath(requested, config2);
  if (candidates === null) {
    strapi.log.warn("mux-video-uploader: webhook for an unknown Mux account refused (404)");
    ctx.status = 404;
    ctx.body = { error: "unknown_mux_account" };
    return;
  }
  const verification = verifyMuxWebhookSignature({
    rawBody: toRawBodyString(body?.[UNPARSED_BODY]),
    header: ctx.request.headers["mux-signature"],
    secrets: candidates.map((entry) => entry.secret)
  });
  if (verification.valid === false) {
    const where = requested === void 0 ? "" : ` (account ${requested})`;
    const message = `mux-video-uploader: webhook signature check failed (${verification.reason}), mode=${mode}${where}`;
    if (WEBHOOK_CONFIG_FAILURES.includes(verification.reason)) {
      strapi.log.error(message);
    } else {
      strapi.log.warn(message);
    }
    if (mode === "enforce") {
      ctx.status = verification.reason === "missing_header" ? 401 : 403;
      ctx.body = { error: "invalid_webhook_signature" };
      return;
    }
  }
  const account = requested !== void 0 ? candidates[0]?.account ?? String(requested) : verification.valid ? candidates[verification.matchedIndex].account : DEFAULT_ACCOUNT;
  try {
    const outcome = await processWebhookEvent(body, account);
    if (outcome === void 0) {
      ctx.send("ignored");
    } else {
      const [id, params] = outcome;
      const result = await queryAsset(ASSET_MODEL, id, "update", { data: params.data });
      ctx.send(result);
    }
  } catch (error) {
    strapi.log.error("Webhook processing failed:", error);
    ctx.send({ error: "Webhook processing failed" }, 500);
  }
};
muxWebhookHandler.signatureVerified = true;
muxWebhookHandler.accountsScoped = true;
const SIGNABLE_TYPES = ["video", "thumbnail", "storyboard", "animated"];
const GATED_TYPES = ["video", "storyboard"];
const resolveOwningContent = async (assetDocumentId, relations, status) => {
  for (const entityType of relations) {
    const entity = await strapi.documents(`api::${entityType}.${entityType}`).findFirst({
      status,
      filters: { mux_asset: { documentId: { $eq: assetDocumentId } } },
      fields: ["documentId", "pricing", "deleted_at"],
      populate: { profile: { fields: ["documentId"], populate: { user: { fields: ["id"] } } } }
    });
    if (entity) return { entityType, entity };
  }
  return void 0;
};
const signMuxPlaybackId = async (ctx) => {
  const { documentId: playbackId } = ctx.params;
  const { type } = ctx.query;
  if (typeof type !== "string" || !SIGNABLE_TYPES.includes(type)) {
    ctx.badRequest("Invalid or missing type");
    return;
  }
  const asset = await strapi.db.query(ASSET_MODEL).findOne({ where: { playback_id: playbackId } });
  if (!asset) {
    ctx.notFound("mux-asset.notFound");
    return;
  }
  const attributes = strapi.contentType(ASSET_MODEL)?.attributes ?? {};
  const contentRelations = ["lesson", "course"].filter((relation) => relation in attributes);
  if (GATED_TYPES.includes(type) && contentRelations.length > 0) {
    const published = await resolveOwningContent(asset.documentId, contentRelations, "published");
    const owning = published ?? await resolveOwningContent(asset.documentId, contentRelations, "draft");
    if (owning) {
      const { entity, entityType } = owning;
      const isLive = Boolean(published) && !entity.deleted_at;
      const isFree = isLive && Array.isArray(entity.pricing) && entity.pricing.includes("free");
      if (!isFree) {
        const isAdminPanel = ctx.state.auth?.strategy?.name === "admin";
        if (!isAdminPanel) {
          const user = ctx.state.user;
          if (!user) {
            ctx.unauthorized();
            return;
          }
          const isAdmin = user.role?.type === "admin";
          const isOwner = entity.profile?.user?.id === user.id;
          if (!isAdmin && !isOwner) {
            let entitled = false;
            if (isLive) {
              const entitlementService = strapi.services?.["api::entitlement.entitlement"];
              if (typeof entitlementService?.checkPaidSingle !== "function") {
                strapi.log.warn(
                  "signMuxPlaybackId: api::entitlement.entitlement.checkPaidSingle unavailable — refusing to sign paid content"
                );
              } else {
                entitled = await entitlementService.checkPaidSingle(user, entity.documentId, entityType);
              }
            }
            if (!entitled) {
              ctx.forbidden();
              return;
            }
          }
        }
      }
    }
  }
  let result;
  try {
    result = await getService("mux").signPlaybackId(playbackId, type, accountOfAsset(asset));
  } catch (error) {
    if (!(error instanceof AccountNotConfiguredError)) throw error;
    strapi.log.error(
      `mux-video-uploader: cannot sign playback id — account ${error.account ?? "(invalid)"} is not configured`
    );
    ctx.status = 503;
    ctx.body = {
      data: null,
      error: { status: 503, name: "ServiceUnavailableError", message: "mux_account_not_configured" }
    };
    return;
  }
  ctx.send(result);
};
signMuxPlaybackId.entitlementGated = true;
const textTrack = async (ctx) => {
  const { documentId } = ctx.params;
  const { expires, signature } = ctx.query;
  let allowed = false;
  try {
    allowed = isValidTextTrackSignature(resolveTextTrackKey(await getConfig()), documentId, expires, signature);
  } catch {
    allowed = false;
  }
  if (!allowed) {
    ctx.notFound("mux-text-track.notFound");
    return;
  }
  const track = await queryAsset(TEXT_TRACK_MODEL, documentId, "findOne");
  if (!track) {
    ctx.notFound("mux-text-track.notFound");
    return;
  }
  const contentType = `${track.file.type}; charset=utf-8`;
  ctx.set({ "Content-Type": contentType, "Content-Disposition": `attachment; filename=${track.file.name}` });
  ctx.type = `${track.file.type}; charset=utf-8`;
  ctx.body = track.file.contents;
};
const mux = {
  // Validation errors (400) pass through; a failing Mux call answers 502 mux_upload_failed,
  // any other unexpected error (database …) a fixed 500. Neither carries the original text.
  postDirectUpload: withUploadErrors("mux.postDirectUpload", postDirectUpload),
  postRemoteUpload: withUploadErrors("mux.postRemoteUpload", postRemoteUpload),
  deleteMuxAsset,
  muxWebhookHandler,
  thumbnail,
  storyboard,
  signMuxPlaybackId,
  textTrack,
  animated
};
const isConfigured = async (ctx) => {
  const { accessTokenId, secretKey, webhookSigningSecret } = await getConfig();
  if (!accessTokenId) ctx.send(false);
  else if (!secretKey) ctx.send(false);
  else if (!webhookSigningSecret) ctx.send(false);
  else ctx.send(true);
};
const muxSettings = { isConfigured };
const controllers = {
  "mux-asset": muxAsset,
  mux,
  "mux-settings": muxSettings
};
const middlewares = {};
const policies = {};
const routes$2 = [
  {
    method: "POST",
    path: "/mux-video-uploader/direct-upload",
    handler: "mux.postDirectUpload",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "POST",
    path: "/mux-video-uploader/remote-upload",
    handler: "mux.postRemoteUpload",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "DELETE",
    path: "/mux-video-uploader/mux-asset/:documentId",
    handler: "mux.deleteMuxAsset",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "POST",
    path: "/mux-video-uploader/webhook-handler",
    handler: "mux.muxWebhookHandler",
    config: {
      auth: false,
      prefix: false
    }
  },
  // v3.6.0: one endpoint per Mux account; verified with that account's secret only
  {
    method: "POST",
    path: "/mux-video-uploader/webhook-handler/:account",
    handler: "mux.muxWebhookHandler",
    config: {
      auth: false,
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/thumbnail/:documentId",
    handler: "mux.thumbnail",
    config: {
      auth: false,
      prefix: false,
      description: "Proxies thumbnail requests to load correctly within the Strapi Admin Dashboard"
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/storyboard/:documentId",
    handler: "mux.storyboard",
    config: {
      auth: false,
      prefix: false,
      description: "Proxies storyboard requests to load correctly within the Strapi Admin Dashboard"
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/animated/:documentId",
    handler: "mux.animated",
    config: {
      auth: false,
      prefix: false,
      description: "Proxies animated requests to load correctly within the Strapi Admin Dashboard"
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/sign/:documentId",
    handler: "mux.signMuxPlaybackId",
    config: {
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-text-tracks/:documentId",
    handler: "mux.textTrack",
    config: {
      policies: [],
      prefix: false,
      auth: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset",
    handler: "mux-asset.find",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset/count",
    handler: "mux-asset.count",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset/:documentId",
    handler: "mux-asset.findOne",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset/upload/:uploadId",
    handler: "mux-asset.getByUploadId",
    config: {
      policies: [],
      prefix: false,
      description: "Get mux assets by asset ID"
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset/asset/:assetId",
    handler: "mux-asset.getByAssetId",
    config: {
      policies: [],
      prefix: false,
      description: "Get mux assets by asset ID"
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-asset/playback/:playbackId",
    handler: "mux-asset.getByPlaybackId",
    config: {
      policies: [],
      prefix: false,
      description: "Get mux asset by playback ID"
    }
  },
  {
    method: "POST",
    path: "/mux-video-uploader/mux-asset",
    handler: "mux-asset.create",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "PUT",
    path: "/mux-video-uploader/mux-asset/:documentId",
    handler: "mux-asset.update",
    config: {
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-video-uploader/mux-settings",
    handler: "mux-settings.isConfigured",
    config: {
      policies: [],
      prefix: false
    }
  }
];
const routes$1 = [
  {
    method: "POST",
    path: "/direct-upload",
    handler: "mux.postDirectUpload",
    config: {
      description: "Proxies direct upload requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "POST",
    path: "/remote-upload",
    handler: "mux.postRemoteUpload",
    config: {
      description: "Proxies remote upload requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "DELETE",
    path: "/mux-asset/:documentId",
    handler: "mux.deleteMuxAsset",
    config: {
      description: "Deletes a MuxAsset based on a supplied document id",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/thumbnail/:documentId",
    handler: "mux.thumbnail",
    config: {
      description: "Proxies thumbnail requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/storyboard/:documentId",
    handler: "mux.storyboard",
    config: {
      description: "Proxies storyboard requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/animated/:documentId",
    handler: "mux.animated",
    config: {
      description: "Proxies animated requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/sign/:documentId",
    handler: "mux.signMuxPlaybackId",
    config: {
      description: "Proxies sign playback ID requests to load correctly within the Strapi Admin Dashboard",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-text-tracks/:documentId",
    handler: "mux.textTrack",
    config: {
      description: "Serves a temporary subtitle file to Mux. Needs the signed URL the plugin gave to Mux.",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset",
    handler: "mux-asset.find",
    config: {
      description: "Returns all the MuxAsset items",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset/count",
    handler: "mux-asset.count",
    config: {
      description: "Returns a count of MuxAsset items",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset/:documentId",
    handler: "mux-asset.findOne",
    config: {
      description: "Returns a MuxAsset based on a supplied document id",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset/upload/:uploadId",
    handler: "mux-asset.getByUploadId",
    config: {
      description: "Get mux assets by asset ID",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset/asset/:assetId",
    handler: "mux-asset.getByAssetId",
    config: {
      description: "Get mux assets by asset ID",
      policies: [],
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-asset/playback/:playbackId",
    handler: "mux-asset.getByPlaybackId",
    config: {
      description: "Get mux asset by playback ID",
      policies: [],
      prefix: false
    }
  },
  {
    method: "POST",
    path: "/mux-asset",
    handler: "mux-asset.create",
    config: {
      description: "Creates a MuxAsset",
      policies: [],
      prefix: false
    }
  },
  {
    method: "PUT",
    path: "/mux-asset/:documentId",
    handler: "mux-asset.update",
    config: {
      description: "Updates a MuxAsset based on a supplied document id",
      policies: [],
      // Match every other content-api route so the mount path is consistent (this was the only
      // route missing it, so PUT landed under /mux-video-uploader/... while the rest were unprefixed)
      prefix: false
    }
  },
  {
    method: "GET",
    path: "/mux-settings",
    handler: "mux-settings.isConfigured",
    config: {
      description: "Checks if the Mux settings are configured",
      policies: [],
      prefix: false
    }
  }
];
const routes = {
  admin: {
    type: "admin",
    routes: routes$2
  },
  "content-api": {
    type: "content-api",
    routes: routes$1
  }
};
const version = "3.6.2";
const pluginPkg = {
  version
};
const SIGNATURE_TYPES = {
  video: "video",
  thumbnail: "thumbnail",
  storyboard: "storyboard",
  animated: "gif"
};
function muxSignatureType(type) {
  return typeof type === "string" && Object.prototype.hasOwnProperty.call(SIGNATURE_TYPES, type) ? SIGNATURE_TYPES[type] : null;
}
const clients = /* @__PURE__ */ new Map();
const getMuxClient = async (key) => {
  const account = await getAccount(key, await getConfig());
  const cached = clients.get(account.key);
  if (cached && cached.tokenId === account.accessTokenId && cached.tokenSecret === account.secretKey) {
    return cached.client;
  }
  const client = new Mux__default.default({
    tokenId: account.accessTokenId,
    tokenSecret: account.secretKey,
    defaultHeaders: {
      "x-source-platform": `Strapi CMS | ${pluginPkg.version}`
    }
  });
  clients.set(account.key, { tokenId: account.accessTokenId, tokenSecret: account.secretKey, client });
  return client;
};
const muxService = () => ({
  accountsScoped: true,
  async signTextTrack(id) {
    return signTextTrack(resolveTextTrackKey(await getConfig()), id);
  },
  async getAssetById(assetId, account) {
    const { video } = await getMuxClient(account);
    return await video.assets.retrieve(assetId);
  },
  async getAssetByUploadId(uploadId, account) {
    const { video } = await getMuxClient(account);
    const assets = await video.assets.list({ upload_id: uploadId });
    return assets.data[0];
  },
  async getDirectUploadUrl({
    config: config2,
    storedTextTracks = [],
    corsOrigin,
    account
  }) {
    if (!corsOrigin || corsOrigin === "*") {
      throw new Error("getDirectUploadUrl: corsOrigin must be an explicit origin");
    }
    const { video } = await getMuxClient(account);
    const newAssetSettings = {
      inputs: uploadConfigToNewAssetInput(config2, storedTextTracks) || [],
      playback_policy: [config2.signed ? "signed" : "public"],
      video_quality: config2.video_quality,
      max_resolution_tier: config2.max_resolution_tier
    };
    const staticRenditions = config2.static_renditions;
    if (staticRenditions && Array.isArray(staticRenditions) && staticRenditions.length > 0) {
      newAssetSettings.static_renditions = staticRenditions;
    } else {
      newAssetSettings.mp4_support = config2.mp4_support;
    }
    return video.uploads.create({
      cors_origin: corsOrigin,
      new_asset_settings: newAssetSettings
    });
  },
  async createRemoteAsset({
    url,
    config: config2,
    storedTextTracks,
    account
  }) {
    const { video } = await getMuxClient(account);
    const assetParams = {
      inputs: uploadConfigToNewAssetInput(config2, storedTextTracks, url) || [],
      playback_policy: [config2.signed ? "signed" : "public"],
      video_quality: config2.video_quality,
      max_resolution_tier: config2.max_resolution_tier
    };
    const staticRenditions = config2.static_renditions;
    if (staticRenditions && Array.isArray(staticRenditions) && staticRenditions.length > 0) {
      assetParams.static_renditions = staticRenditions;
    } else {
      assetParams.mp4_support = config2.mp4_support;
    }
    return video.assets.create(assetParams);
  },
  async deleteAsset(assetId, account) {
    const { video } = await getMuxClient(account);
    await video.assets.delete(assetId);
    return true;
  },
  // Signs with the signing key of the asset's account: a token of one Mux environment is not valid in another
  async signPlaybackId(playbackId, type, account) {
    const signatureType = muxSignatureType(type);
    if (!signatureType) {
      throw new utils.errors.ValidationError("Invalid or missing type");
    }
    const { jwt } = await getMuxClient(account);
    const { playbackSigningSecret, playbackSigningId } = await getAccount(account, await getConfig());
    let baseOptions = {
      keyId: playbackSigningId,
      keySecret: playbackSigningSecret,
      // Uniform 1d: thumbnail/storyboard tokens are baked into server-rendered pages,
      // so a short expiry goes stale mid-session (vivido2-api#145)
      expiration: "1d"
    };
    let params = { width: type === "thumbnail" ? "512" : "" };
    const token = await jwt.signPlaybackId(playbackId, {
      ...baseOptions,
      // @ts-expect-error This `type` type isn't properly exposed by the Mux SDK
      type: signatureType,
      params
    });
    return { token };
  },
  async createAssetTextTracks(assetId, tracks, account) {
    const { video } = await getMuxClient(account);
    return await Promise.all(tracks.map((track) => video.assets.createTrack(assetId, track)));
  },
  async deleteAssetTextTracks(assetId, trackIds, account) {
    const { video } = await getMuxClient(account);
    return await Promise.all(trackIds.map((id) => video.assets.deleteTrack(assetId, id)));
  }
});
muxService.accountsScoped = true;
const services = {
  mux: muxService
};
const index = {
  register,
  bootstrap,
  destroy,
  config,
  controllers,
  routes,
  services,
  contentTypes,
  policies,
  middlewares
};
module.exports = index;
