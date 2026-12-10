import { Context } from 'koa';

import { MuxAssetUpdate } from '../content-types/mux-asset/types';
import { Config } from '../utils';
import {
  contextPopulate,
  hostAttributes,
  ownershipFilter,
  resolveCaller,
  resolvePublicContext,
  toOwnerAsset,
  toPublicAsset,
} from '../utils/asset-access';
import { exactPlaybackId, parseListWindow, parseSort } from '../utils/asset-query';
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

const findOne = async (ctx: Context) => {
  try {
    const { documentId } = ctx.params;

    return await queryAsset(ASSET_MODEL, documentId, 'findOne', { filters: ctx.query });
  } catch (error) {
    console.error('FindOne error:', error);
    throw error;
  }
};

const create = async (ctx: Context) => {
  const body = ctx.request.body;

  try {
    const result = await strapi.documents(ASSET_MODEL).create({ data: body });
    return result;
  } catch (error) {
    console.error('Create error:', error);
    throw error;
  }
};

const update = async (ctx: Context) => {
  try {
    const { documentId } = ctx.params;
    const muxAsset = await queryAsset(ASSET_MODEL, documentId, 'findOne');

    if (!muxAsset) {
      ctx.notFound('mux-asset.notFound');
      return;
    }

    const { title, custom_text_tracks } = <MuxAssetUpdate>ctx.request.body;

    /** Let Mux's webhook handlers notify us of track changes */
    await updateTextTracks(muxAsset, custom_text_tracks);

    if (typeof title === 'string' && title) {
      await queryAsset(ASSET_MODEL, documentId, 'update', { data: { title } });
    }

    return { ok: true };
  } catch (error) {
    console.error('Update error:', error);
    throw error;
  }
};

const del = async (ctx: Context) => {
  try {
    const { documentId } = ctx.params;

    return await queryAsset(ASSET_MODEL, documentId, 'delete');
  } catch (error) {
    console.error('Delete error:', error);
    throw error;
  }
};

/**
 * Get mux asset by upload ID
 */
const getByUploadId = async (ctx: Context) => {
  try {
    const { uploadId } = ctx.params;

    if (!uploadId) {
      return ctx.badRequest('Upload ID is required');
    }

    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { upload_id: uploadId },
    });
  } catch (error) {
    console.error('GetByUploadId error:', error);
    throw error;
  }
};

/**
 * Get mux assets by asset ID
 */
const getByAssetId = async (ctx: Context) => {
  try {
    const { assetId } = ctx.params;

    if (!assetId) {
      return ctx.badRequest('Asset ID is required');
    }

    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { asset_id: assetId },
    });
  } catch (error) {
    console.error('GetByAssetId error:', error);
    throw error;
  }
};

/**
 * Get mux asset by playback ID
 */
const getByPlaybackId = async (ctx: Context) => {
  try {
    const { playbackId } = ctx.params;

    if (!playbackId) {
      return ctx.badRequest('Playback ID is required');
    }

    return await strapi.db.query(ASSET_MODEL).findOne({
      where: { playback_id: playbackId },
    });
  } catch (error) {
    console.error('GetByPlaybackId error:', error);
    throw error;
  }
};

export default {
  // readScoped: read by the host app, which refuses asset reads when the marker is missing
  find: Object.assign(withSafeErrors('mux-asset.find', find), { readScoped: true }),
  findOne,
  count: withSafeErrors('mux-asset.count', count),
  create,
  update,
  del,
  getByUploadId,
  getByAssetId,
  getByPlaybackId,
};
