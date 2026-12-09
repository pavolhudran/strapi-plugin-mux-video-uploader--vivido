"use strict";
const zod = require("zod");
const axios = require("axios");
const crypto = require("node:crypto");
const Mux = require("@mux/mux-node");
const _interopDefault = (e) => e && e.__esModule ? e : { default: e };
const axios__default = /* @__PURE__ */ _interopDefault(axios);
const crypto__default = /* @__PURE__ */ _interopDefault(crypto);
const Mux__default = /* @__PURE__ */ _interopDefault(Mux);
const PLUGIN_NAME = "mux-video-uploader";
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
  await strapi2.admin.services.permission.actionProvider.registerMany(actions);
};
const destroy = ({ strapi: strapi2 }) => {
};
const register = ({ strapi: strapi2 }) => {
};
const config = {
  default: {
    accessTokenId: "",
    secretKey: "",
    webhookSigningSecret: "",
    webhookSignatureMode: "enforce",
    playbackSigningId: "",
    playbackSigningSecret: ""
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
const pluginId$1 = "mux-video-uploader";
const ASSET_MODEL = `plugin::${pluginId$1}.mux-asset`;
const TEXT_TRACK_MODEL = `plugin::${pluginId$1}.mux-text-track`;
const resolveMuxAsset = async (filters) => {
  const muxAssets = await strapi.db.query(ASSET_MODEL).findMany({
    filters
  });
  const asset = muxAssets ? Array.isArray(muxAssets) ? muxAssets[0] : muxAssets : void 0;
  if (!asset) throw new Error("Unable to resolve mux-asset");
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
const getConfig = async () => await strapi.config.get(`plugin::${PLUGIN_NAME}`);
const getService = (name) => {
  return strapi.plugin(PLUGIN_NAME).service(name);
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
const UploadDataWithoutFile = zod.z.object({ title: zod.z.string().min(1) }).and(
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
      return { ...track, id };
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
    url: getStrapiTextTrackUrl(track.id)
  };
}
const BACKEND_URI = strapi.config?.server.url;
function getStrapiTextTrackUrl(id) {
  return `${BACKEND_URI}/${pluginId}/mux-text-tracks/${id}`;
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
  const { token } = await (async () => {
    if (!muxAsset2.signed) return { token: void 0 };
    return getService("mux").signPlaybackId(playback_id, "video");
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
      await getService("mux").deleteAssetTextTracks(asset_id, [
        ...removedTracks.flatMap((t) => t.id || []),
        ...updatedTracks.flatMap((t) => t.prevId || [])
      ]);
    } catch (error) {
      console.error("\n\n[updateTextTracks / deleteAssetTextTracks]", error);
      throw new Error("Unable to delete text tracks in Mux");
    }
  })();
  await (async () => {
    try {
      await getService("mux").createAssetTextTracks(asset_id, newStoredForDownload.map(storedTextTrackToMuxTrack));
    } catch (error) {
      console.error("\n\n[updateTextTracks / createAssetTextTracks]", error);
      throw new Error("Unable to create text tracks in Mux");
    }
  })();
}
const search = async (ctx) => {
  try {
    const params = ctx.query;
    if (!params.sort) {
      params.sort = "createdAt";
    }
    if (!params.order) {
      params.order = "desc";
    }
    return await strapi.documents(ASSET_MODEL).findMany(params);
  } catch (error) {
    console.error("Search error:", error);
    throw error;
  }
};
const find = async (ctx) => {
  try {
    const entities = await search(ctx);
    const totalCount = await count(ctx);
    const items = entities.map((entity) => entity);
    return { items, totalCount };
  } catch (error) {
    console.error("Find error:", error);
    throw error;
  }
};
const findOne = async (ctx) => {
  try {
    const { documentId } = ctx.params;
    return await queryAsset(ASSET_MODEL, documentId, "findOne", { filters: ctx.query });
  } catch (error) {
    console.error("FindOne error:", error);
    throw error;
  }
};
const count = async (ctx) => {
  try {
    const params = ctx.query;
    return await strapi.documents(ASSET_MODEL).count(params);
  } catch (error) {
    console.error("Count error:", error);
    throw error;
  }
};
const create = async (ctx) => {
  const body = ctx.request.body;
  try {
    const result = await strapi.documents(ASSET_MODEL).create({ data: body });
    return result;
  } catch (error) {
    console.error("Create error:", error);
    throw error;
  }
};
const update = async (ctx) => {
  try {
    const { documentId } = ctx.params;
    const muxAsset2 = await queryAsset(ASSET_MODEL, documentId, "findOne");
    if (!muxAsset2) {
      ctx.notFound("mux-asset.notFound");
      return;
    }
    const { title, custom_text_tracks } = ctx.request.body;
    await updateTextTracks(muxAsset2, custom_text_tracks);
    if (typeof title === "string" && title) {
      await queryAsset(ASSET_MODEL, documentId, "update", { data: { title } });
    }
    return { ok: true };
  } catch (error) {
    console.error("Update error:", error);
    throw error;
  }
};
const del = async (ctx) => {
  try {
    const { documentId } = ctx.params;
    return await queryAsset(ASSET_MODEL, documentId, "delete");
  } catch (error) {
    console.error("Delete error:", error);
    throw error;
  }
};
const getByUploadId = async (ctx) => {
  try {
    const { uploadId } = ctx.params;
    if (!uploadId) {
      return ctx.badRequest("Upload ID is required");
    }
    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { upload_id: uploadId }
    });
  } catch (error) {
    console.error("GetByUploadId error:", error);
    throw error;
  }
};
const getByAssetId = async (ctx) => {
  try {
    const { assetId } = ctx.params;
    if (!assetId) {
      return ctx.badRequest("Asset ID is required");
    }
    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { asset_id: assetId }
    });
  } catch (error) {
    console.error("GetByAssetId error:", error);
    throw error;
  }
};
const getByPlaybackId = async (ctx) => {
  try {
    const { playbackId } = ctx.params;
    if (!playbackId) {
      return ctx.badRequest("Playback ID is required");
    }
    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { playback_id: playbackId }
    });
  } catch (error) {
    console.error("GetByPlaybackId error:", error);
    throw error;
  }
};
const muxAsset = {
  find,
  findOne,
  count,
  create,
  update,
  del,
  getByUploadId,
  getByAssetId,
  getByPlaybackId
};
function parseRequest(ctx, bodySchema, paramsSchema, querySchema) {
  let bodyObject;
  try {
    const requestBody = ctx.request.body;
    bodyObject = requestBody && typeof requestBody === "object" ? requestBody : JSON.parse(requestBody);
  } catch (error) {
    ctx.badRequest("InvalidBody", { errors: { body: "invalid body" } });
    throw new Error("invalid-body");
  }
  const body = bodySchema?.safeParse(bodyObject);
  const params = paramsSchema?.safeParse(ctx.params);
  const query = querySchema?.safeParse(ctx.query);
  if (body && (!body.success || "error" in body)) {
    const errorMsg = "error" in body && typeof body.error === "object" && body.error && "message" in body.error ? body.error.message : "invalid-body";
    ctx.badRequest("ValidationError", {
      errors: {
        body: errorMsg
      }
    });
    throw new Error(errorMsg);
  }
  if (params && (!params.success || "error" in params)) {
    const errorMsg = "error" in params && typeof params.error === "object" && params.error && "message" in params.error ? params.error.message : "invalid-params";
    ctx.badRequest("ValidationError", {
      errors: {
        params: errorMsg
      }
    });
    throw new Error(errorMsg);
  }
  if (query && (!query.success || "error" in query)) {
    const errorMsg = "error" in query && typeof query.error === "object" && query.error && "message" in query.error ? query.error.message : "invalid-query";
    ctx.badRequest("ValidationError", {
      errors: {
        query: errorMsg
      }
    });
    throw new Error(errorMsg);
  }
  return {
    body: body?.data,
    params: params?.data,
    query: query?.data
  };
}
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
  let matched = false;
  for (const secret of secrets) {
    const expected = computeSignature(secret, parsed.timestamp, rawBody);
    for (const signature of parsed.signatures) {
      if (safeEqualHex(expected, signature)) matched = true;
    }
  }
  return matched ? { valid: true } : { valid: false, reason: "signature_mismatch" };
};
const processWebhookEvent = async (webhookEvent) => {
  const { type, data } = webhookEvent;
  switch (type) {
    case "video.upload.asset_created": {
      try {
        const muxAsset2 = await resolveMuxAsset({ upload_id: data.id });
        return [
          muxAsset2.id,
          {
            data: { asset_id: data.asset_id }
          }
        ];
      } catch (error) {
        console.log(`INFO: Skipping video.upload.asset_created webhook - no matching upload_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id });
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
        console.log(`INFO: Skipping video.asset.ready webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.updated": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id });
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: data
            }
          }
        ];
      } catch (error) {
        console.log(`INFO: Skipping video.asset.updated webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.static_renditions.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id });
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: data
            }
          }
        ];
      } catch (error) {
        console.log(`INFO: Skipping video.asset.static_renditions.ready webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.static_rendition.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        console.log(
          `INFO: Skipping video.asset.static_rendition.ready webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.created": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        console.log(
          `INFO: Skipping video.asset.static_rendition.created webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        console.log(
          `INFO: Skipping video.asset.static_rendition.errored webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.skipped": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        console.log(
          `INFO: Skipping video.asset.static_rendition.skipped webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.asset.static_rendition.deleted": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        return [
          muxAsset2.id,
          {
            data: {
              asset_data: completeAssetData
            }
          }
        ];
      } catch (error) {
        console.log(
          `INFO: Skipping video.asset.static_rendition.deleted webhook - no matching asset_id: ${data.asset_id}`
        );
        return void 0;
      }
    }
    case "video.upload.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ upload_id: data.id });
        return [
          muxAsset2.id,
          {
            data: {
              error_message: `There was an unexpected error during upload`
            }
          }
        ];
      } catch (error) {
        console.log(`INFO: Skipping video.upload.errored webhook - no matching upload_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.errored": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.id });
        return [
          muxAsset2.id,
          {
            data: {
              error_message: `${data.errors.type}: ${data.errors.messages[0] || ""}`
            }
          }
        ];
      } catch (error) {
        console.log(`INFO: Skipping video.asset.errored webhook - no matching asset_id: ${data.id}`);
        return void 0;
      }
    }
    case "video.asset.track.ready": {
      try {
        const muxAsset2 = await resolveMuxAsset({ asset_id: data.asset_id });
        const completeAssetData = await getService("mux").getAssetById(data.asset_id);
        if (completeAssetData.tracks) {
          const newTextTracks = completeAssetData.tracks.filter(
            (track) => track.type === "text" && track.text_type === "subtitles" && track.status === "ready" && track.text_source === "generated_vod"
          );
          if (newTextTracks.length > 0) {
            try {
              const signedToken = muxAsset2.signed ? (await getService("mux").signPlaybackId(muxAsset2.playback_id, "video")).token : void 0;
              const tracksToStore = await Promise.all(
                newTextTracks.map(async (track) => {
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
        console.log(`INFO: Skipping video.asset.track.ready webhook - no matching asset_id: ${data.asset_id}`);
        return void 0;
      }
    }
    default:
      return void 0;
  }
};
const thumbnail = async (ctx) => {
  const { documentId } = ctx.params;
  const { token, time, width, height, rotate, fit_mode, flip_v, flip_h, format = "jpg" } = ctx.query;
  let imageUrl = `https://image.mux.com/${documentId}/thumbnail.${format}`;
  const queryParams = new URLSearchParams();
  if (token) {
    queryParams.append("token", token);
  }
  if (time !== void 0) {
    queryParams.append("time", time);
  }
  if (width !== void 0) {
    queryParams.append("width", width);
  }
  if (height !== void 0) {
    queryParams.append("height", height);
  }
  if (rotate !== void 0) {
    queryParams.append("rotate", rotate);
  }
  if (fit_mode !== void 0) {
    queryParams.append("fit_mode", fit_mode);
  }
  if (flip_v !== void 0) {
    queryParams.append("flip_v", flip_v);
  }
  if (flip_h !== void 0) {
    queryParams.append("flip_h", flip_h);
  }
  const queryString = queryParams.toString();
  if (queryString) {
    imageUrl += `?${queryString}`;
  }
  const response = await axios__default.default.get(imageUrl, {
    responseType: "stream"
  });
  const contentType = `image/${format}`;
  ctx.response.set("content-type", contentType);
  ctx.body = response.data;
};
const storyboard = async (ctx) => {
  const { documentId } = ctx.params;
  const { token, format = "webp" } = ctx.query;
  const extension = ctx.path.endsWith(".json") ? "json" : "vtt";
  let imageUrl = `https://image.mux.com/${documentId}/storyboard.${extension}`;
  const queryParams = new URLSearchParams();
  queryParams.append("format", format);
  if (token) {
    queryParams.append("token", token);
  }
  imageUrl += `?${queryParams.toString()}`;
  const response = await axios__default.default.get(imageUrl, {
    responseType: "stream"
  });
  const contentType = `application/${extension}`;
  ctx.response.set("content-type", contentType);
  ctx.body = response.data;
};
const animated = async (ctx) => {
  const { documentId } = ctx.params;
  const { token, start, end, width, height, fps, format = "gif" } = ctx.query;
  let imageUrl = `https://image.mux.com/${documentId}/animated.${format}`;
  const queryParams = new URLSearchParams();
  if (start !== void 0) {
    queryParams.append("start", start);
  }
  if (end !== void 0) {
    queryParams.append("end", end);
  }
  if (width !== void 0) {
    queryParams.append("width", width);
  }
  if (height !== void 0) {
    queryParams.append("height", height);
  }
  if (fps !== void 0) {
    queryParams.append("fps", fps);
  }
  if (token) {
    queryParams.append("token", token);
  }
  const queryString = queryParams.toString();
  if (queryString) {
    imageUrl += `?${queryString}`;
  }
  const response = await axios__default.default.get(imageUrl, {
    responseType: "stream"
  });
  const contentType = `image/${format}`;
  ctx.response.set("content-type", contentType);
  ctx.body = response.data;
};
async function parseUploadRequest(ctx) {
  const params = parseRequest(ctx, UploadDataWithoutFile, null, null);
  const config2 = UploadConfig.safeParse(params.body);
  if (!config2.success) {
    throw new Error(config2.error.message);
  }
  const { custom_text_tracks = [] } = config2.data;
  const storedTextTracks = await storeTextTracks(custom_text_tracks);
  return {
    storedTextTracks,
    config: config2.data,
    params
  };
}
const postDirectUpload = async (ctx) => {
  const { config: config2, storedTextTracks, params } = await parseUploadRequest(ctx);
  const result = await getService("mux").getDirectUploadUrl({
    config: config2,
    storedTextTracks,
    corsOrigin: ctx.request.header.origin
  });
  const data = {
    title: params.body?.title || "",
    upload_id: result.id,
    ...config2
  };
  await strapi.documents(ASSET_MODEL).create({ data });
  ctx.send(result);
};
const postRemoteUpload = async (ctx) => {
  const { config: config2, storedTextTracks, params } = await parseUploadRequest(ctx);
  if (params.body?.upload_type !== "url" || !params.body.url) {
    ctx.badRequest("ValidationError", { errors: { url: ["url cannot be empty"] } });
    return;
  }
  const result = await getService("mux").createRemoteAsset({ config: config2, storedTextTracks, url: params.body.url });
  const data = {
    asset_id: result.id,
    title: params.body?.title || "",
    url: params.body.url,
    ...config2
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
  const deleteRes = await queryAsset(ASSET_MODEL, params.documentId, "delete");
  if (!deleteRes) {
    ctx.send({ success: false });
    return;
  }
  const result = { success: true, deletedOnMux: false };
  if (query.delete_on_mux) {
    try {
      const assetId = asset_id !== "" ? asset_id : (await getService("mux").getAssetByUploadId(upload_id)).id;
      const deletedOnMux = await getService("mux").deleteAsset(assetId);
      result.deletedOnMux = deletedOnMux;
    } catch (err) {
    }
  }
  ctx.send(result);
};
const UNPARSED_BODY = Symbol.for("unparsedBody");
const WEBHOOK_CONFIG_FAILURES = ["missing_secret", "missing_raw_body"];
const muxWebhookHandler = async (ctx) => {
  const body = ctx.request.body;
  const config2 = await getConfig();
  const mode = config2.webhookSignatureMode === "warn" ? "warn" : "enforce";
  const verification = verifyMuxWebhookSignature({
    rawBody: toRawBodyString(body?.[UNPARSED_BODY]),
    header: ctx.request.headers["mux-signature"],
    secrets: parseSigningSecrets(config2.webhookSigningSecret)
  });
  if (verification.valid === false) {
    const message = `mux-video-uploader: webhook signature check failed (${verification.reason}), mode=${mode}`;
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
  try {
    const outcome = await processWebhookEvent(body);
    if (outcome === void 0) {
      ctx.send("ignored");
    } else {
      const [id, params] = outcome;
      const result = await queryAsset(ASSET_MODEL, id, "update", { data: params.data });
      ctx.send(result);
    }
  } catch (error) {
    strapi.log.error("Webhook processing failed:", error);
    ctx.status = 500;
    ctx.send({ error: "Webhook processing failed" });
  }
};
muxWebhookHandler.signatureVerified = true;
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
  const result = await getService("mux").signPlaybackId(playbackId, type);
  ctx.send(result);
};
signMuxPlaybackId.entitlementGated = true;
const textTrack = async (ctx) => {
  const { documentId } = ctx.params;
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
  postDirectUpload,
  postRemoteUpload,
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
      description: "Proxies text track requests to load correctly within the Strapi Admin Dashboard",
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
const version = "3.4.2";
const pluginPkg = {
  version
};
const getMuxClient = async () => {
  const { accessTokenId, secretKey } = await getConfig();
  return new Mux__default.default({
    tokenId: accessTokenId,
    tokenSecret: secretKey,
    defaultHeaders: {
      "x-source-platform": `Strapi CMS | ${pluginPkg.version}`
    }
  });
};
const muxService = () => ({
  async getAssetById(assetId) {
    const { video } = await getMuxClient();
    return await video.assets.retrieve(assetId);
  },
  async getAssetByUploadId(uploadId) {
    const { video } = await getMuxClient();
    const assets = await video.assets.list({ upload_id: uploadId });
    return assets.data[0];
  },
  async getDirectUploadUrl({
    config: config2,
    storedTextTracks = [],
    corsOrigin = "*"
  }) {
    const { video } = await getMuxClient();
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
    storedTextTracks
  }) {
    const { video } = await getMuxClient();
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
  async deleteAsset(assetId) {
    const { video } = await getMuxClient();
    await video.assets.delete(assetId);
    return true;
  },
  async signPlaybackId(playbackId, type) {
    const { jwt } = await getMuxClient();
    const { playbackSigningSecret, playbackSigningId } = await getConfig();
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
      type,
      params
    });
    return { token };
  },
  async createAssetTextTracks(assetId, tracks) {
    const { video } = await getMuxClient();
    return await Promise.all(tracks.map((track) => video.assets.createTrack(assetId, track)));
  },
  async deleteAssetTextTracks(assetId, trackIds) {
    const { video } = await getMuxClient();
    return await Promise.all(trackIds.map((id) => video.assets.deleteTrack(assetId, id)));
  }
});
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
