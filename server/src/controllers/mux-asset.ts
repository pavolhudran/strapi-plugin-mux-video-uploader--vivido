import { Context } from 'koa';

import { MuxAssetUpdate } from '../content-types/mux-asset/types';
import { Config } from '../utils';
import {
  contextPopulate,
  hostAttributes,
  ownerPopulate,
  ownershipFilter,
  ownerUserIdOf,
  resolveCaller,
  resolvePublicContext,
  toOwnerAsset,
  toOwnerRow,
  toPublicAsset,
} from '../utils/asset-access';
import { exactPlaybackId, isValidMuxId, parseListWindow, parseSort } from '../utils/asset-query';
import {
  isUploader,
  isValidAssetTitle,
  isValidUploadId,
  pickCreateData,
  resolveAssetTitle,
  resolveTitleUpdate,
} from '../utils/asset-write';
import { withSafeErrors } from '../utils/errors';
import { queryAsset } from '../utils/resolve-mux-asset';
import { updateTextTracks } from '../utils/text-tracks';
import { ASSET_MODEL } from '../utils/types';

const EMPTY_LIST = { items: [], totalCount: 0 };

// --- admin (admin panel operators and site admins): unscoped, driven by the admin UI's own params ---

const adminSearch = async (ctx: Context) => {
  const params: any = ctx.query;

  if (!params.sort) {
    params.sort = 'createdAt';
  }

  if (!params.order) {
    params.order = 'desc';
  }

  return strapi.documents(ASSET_MODEL).findMany(params);
};

const adminCount = async (ctx: Context) => strapi.documents(ASSET_MODEL).count(ctx.query as any);

// --- content API callers ---

// Caller filters go through Strapi's own query validation/sanitisation (private fields, operators,
// relations the role may not read). Caller populate, fields and unknown params are ignored.
const sanitizeCallerFilters = async (ctx: Context): Promise<Record<string, unknown>> => {
  const filters = (ctx.query as any)?.filters;
  if (!filters || typeof filters !== 'object') return {};

  const contentType = strapi.contentType(ASSET_MODEL as any);
  const auth = ctx.state.auth;

  await strapi.contentAPI.validate.query({ filters }, contentType, { auth });
  const sanitized: any = await strapi.contentAPI.sanitize.query({ filters }, contentType, { auth });

  return sanitized?.filters && typeof sanitized.filters === 'object' ? sanitized.filters : {};
};

// Ownership scope AND the caller's (sanitised) filters; null = this caller can own nothing
const ownedFilters = async (ctx: Context, userId: number): Promise<Record<string, unknown> | null> => {
  const scope = ownershipFilter(userId, hostAttributes());
  if (!scope) return null;

  const callerFilters = await sanitizeCallerFilters(ctx);
  return { $and: [scope, callerFilters].filter((clause) => Object.keys(clause).length > 0) };
};

const dedupe = (rows: any[]): any[] => {
  const seen = new Map<string | number, any>();
  for (const row of rows) {
    const key = row?.documentId ?? row?.id;
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
};

const findOwned = async (ctx: Context, userId: number) => {
  const filters = await ownedFilters(ctx, userId);
  if (!filters) return EMPTY_LIST;

  const { start, limit } = parseListWindow(ctx.query);
  const rows = await strapi.documents(ASSET_MODEL).findMany({
    filters,
    sort: parseSort(ctx.query),
    start,
    limit,
    populate: contextPopulate(hostAttributes()),
  } as any);
  const totalCount = await strapi.documents(ASSET_MODEL).count({ filters } as any);

  return { items: dedupe(rows).map(toOwnerAsset), totalCount };
};

// Asset by playback id, only when it is attached to publicly visible content; safe projection
const findPublicByPlaybackId = async (playbackId: string) => {
  const asset = await strapi.db
    .query(ASSET_MODEL)
    .findOne({ where: { playback_id: playbackId }, orderBy: { id: 'asc' } });
  if (!asset) return null;

  const config = await Config.getConfig();
  const context = await resolvePublicContext(
    asset.documentId,
    hostAttributes(),
    config.publicReadsRequireVerified !== false
  );

  return Object.keys(context).length > 0 ? toPublicAsset(asset, context) : null;
};

/**
 * GET /mux-asset
 * admin → everything; user → own assets (plus an exact playback lookup of public content);
 * anonymous → exact playback lookup of public content only, never a listing.
 */
const find = async (ctx: Context) => {
  const caller = resolveCaller(ctx);

  if (caller.kind === 'admin') {
    const items = await adminSearch(ctx);
    const totalCount = await adminCount(ctx);
    return { items, totalCount };
  }

  const playbackId = exactPlaybackId(ctx.query);

  if (caller.kind === 'user') {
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

const count = async (ctx: Context) => {
  const caller = resolveCaller(ctx);

  if (caller.kind === 'admin') return adminCount(ctx);

  if (caller.kind === 'anonymous') {
    ctx.unauthorized();
    return;
  }

  const filters = await ownedFilters(ctx, caller.userId);
  return filters ? strapi.documents(ASSET_MODEL).count({ filters } as any) : 0;
};

// One row the caller owns, as plain scalars; null when it does not exist or belongs to someone else
const findOwnedRow = async (userId: number, where: Record<string, unknown>) => {
  const row = await strapi.db.query(ASSET_MODEL).findOne({
    where,
    orderBy: { id: 'asc' },
    populate: ownerPopulate(hostAttributes()),
  });

  return row && ownerUserIdOf(row) === userId ? toOwnerRow(row) : null;
};

// Shared flow of the lookups by upload id / asset id / document id: admin → legacy, user → own row, else refuse
const ownedLookup = async (
  ctx: Context,
  id: unknown,
  where: Record<string, unknown>,
  legacy: () => Promise<unknown>
) => {
  if (!isValidMuxId(id)) {
    ctx.badRequest('Invalid id');
    return;
  }

  const caller = resolveCaller(ctx);
  if (caller.kind === 'admin') return legacy();

  if (caller.kind === 'anonymous') {
    ctx.unauthorized();
    return;
  }

  const row = await findOwnedRow(caller.userId, where);
  if (!row) {
    ctx.notFound('mux-asset.notFound');
    return;
  }

  return row;
};

const findOne = async (ctx: Context) => {
  const { documentId } = ctx.params;
  return ownedLookup(ctx, documentId, { documentId }, () => queryAsset(ASSET_MODEL, documentId, 'findOne'));
};

/**
 * Get mux asset by upload ID
 */
const getByUploadId = async (ctx: Context) => {
  const { uploadId } = ctx.params;
  return ownedLookup(ctx, uploadId, { upload_id: uploadId }, () =>
    strapi.db.query(ASSET_MODEL).findOne({ where: { upload_id: uploadId } })
  );
};

/**
 * Get mux assets by asset ID
 */
const getByAssetId = async (ctx: Context) => {
  const { assetId } = ctx.params;
  return ownedLookup(ctx, assetId, { asset_id: assetId }, () =>
    strapi.db.query(ASSET_MODEL).findOne({ where: { asset_id: assetId } })
  );
};

/**
 * Get mux asset by playback ID: owner → full row, anyone else → public projection of public content
 */
const getByPlaybackId = async (ctx: Context) => {
  const { playbackId } = ctx.params;

  if (!isValidMuxId(playbackId)) {
    ctx.badRequest('Invalid id');
    return;
  }

  const caller = resolveCaller(ctx);
  if (caller.kind === 'admin') {
    return strapi.db.query(ASSET_MODEL).findOne({ where: { playback_id: playbackId } });
  }

  const row =
    (caller.kind === 'user' ? await findOwnedRow(caller.userId, { playback_id: playbackId }) : null) ??
    (await findPublicByPlaybackId(playbackId));

  if (!row) {
    ctx.notFound('mux-asset.notFound');
    return;
  }

  return row;
};

const create = async (ctx: Context) => {
  const caller = resolveCaller(ctx);

  // Admin panel operators and site admins: unchanged
  if (caller.kind === 'admin') {
    return strapi.documents(ASSET_MODEL).create({ data: ctx.request.body });
  }

  if (caller.kind === 'anonymous') {
    ctx.unauthorized();
    return;
  }

  const data = pickCreateData(ctx.request.body);
  if (!isValidAssetTitle(data.title)) {
    ctx.badRequest('title must be a text of at most 255 characters');
    return;
  }
  // D09-1b: no title yet (the host app's upload fallback sends '') → placeholder the schema accepts
  data.title = resolveAssetTitle(data.title);

  // D09-1a: an upload id is taken only in the Mux id shape and only when no row has it yet,
  // so nobody can register (and then own through polling) somebody else's upload
  if ('upload_id' in data) {
    if (!isValidUploadId(data.upload_id)) {
      ctx.badRequest('upload_id must be a Mux upload id');
      return;
    }

    const taken = await strapi.db.query(ASSET_MODEL).findOne({ where: { upload_id: data.upload_id }, select: ['id'] });
    if (taken) {
      ctx.conflict('mux-asset.uploadIdTaken');
      return;
    }
  }

  // The uploader is always the caller, never a value from the body
  if ('uploader_user_id' in hostAttributes()) {
    data.uploader_user_id = caller.userId;
  }

  const created = await strapi.documents(ASSET_MODEL).create({ data } as any);
  return toOwnerRow(created);
};

const update = async (ctx: Context) => {
  const { documentId } = ctx.params;
  const caller = resolveCaller(ctx);

  if (caller.kind === 'anonymous') {
    ctx.unauthorized();
    return;
  }

  // D09-3: a non-admin caller must be the uploader of the row. Unknown and foreign assets
  // answer the same 404. A host schema without uploader_user_id has no uploader: admins only.
  if (caller.kind === 'user') {
    const row = await strapi.db.query(ASSET_MODEL).findOne({ where: { documentId } });
    if (!isUploader(row, caller.userId)) {
      ctx.notFound('mux-asset.notFound');
      return;
    }
  }

  const muxAsset = await queryAsset(ASSET_MODEL, documentId, 'findOne');

  if (!muxAsset) {
    ctx.notFound('mux-asset.notFound');
    return;
  }

  const { title, custom_text_tracks } = <MuxAssetUpdate>ctx.request.body;

  // Checked before anything is written (the text tracks are changed first)
  const titleUpdate = resolveTitleUpdate(title);
  if (!titleUpdate.ok) {
    ctx.badRequest('title must be a text of 3 to 255 characters');
    return;
  }

  /** Let Mux's webhook handlers notify us of track changes */
  await updateTextTracks(muxAsset, custom_text_tracks);

  if (titleUpdate.title !== null) {
    await queryAsset(ASSET_MODEL, documentId, 'update', { data: { title: titleUpdate.title } });
  }

  return { ok: true };
};

const del = async (ctx: Context) => {
  const { documentId } = ctx.params;

  return queryAsset(ASSET_MODEL, documentId, 'delete');
};

// Every action: unexpected errors are logged on the server and answered with a fixed 500 body (#56)
export default {
  // readScoped: read by the host app, which refuses asset reads when the marker is missing (#52)
  find: Object.assign(withSafeErrors('mux-asset.find', find), { readScoped: true }),
  findOne: withSafeErrors('mux-asset.findOne', findOne),
  count: withSafeErrors('mux-asset.count', count),
  create: withSafeErrors('mux-asset.create', create),
  update: withSafeErrors('mux-asset.update', update),
  del: withSafeErrors('mux-asset.del', del),
  getByUploadId: withSafeErrors('mux-asset.getByUploadId', getByUploadId),
  getByAssetId: withSafeErrors('mux-asset.getByAssetId', getByAssetId),
  getByPlaybackId: withSafeErrors('mux-asset.getByPlaybackId', getByPlaybackId),
};
