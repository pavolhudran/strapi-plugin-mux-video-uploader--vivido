import type { Context } from 'koa';

import { ASSET_MODEL } from './types';

export type Caller = { kind: 'admin' } | { kind: 'user'; userId: number } | { kind: 'anonymous' };

type Attributes = Record<string, unknown>;

// Relations exist only when the host app extends the mux-asset schema (vivido2-api does)
export const CONTENT_RELATIONS = ['lesson', 'course', 'playlist'] as const;
export const OWNER_RELATIONS = [...CONTENT_RELATIONS, 'profile'] as const;

const SECURITY_FIELDS = ['documentId', 'visibility', 'blocked', 'verified'] as const;

export const PUBLIC_ASSET_FIELDS = [
  'id',
  'documentId',
  'title',
  'playback_id',
  'signed',
  'isReady',
  'duration',
  'aspect_ratio',
  'chapters',
] as const;

// Never part of a content-API answer
const HIDDEN_KEYS = ['uploader_user_id', 'createdBy', 'updatedBy'];

// Admin panel operators (admin auth strategy) and site admins (role type admin) see everything
export const resolveCaller = (ctx: Context): Caller => {
  const state: any = ctx.state ?? {};
  if (state.auth?.strategy?.name === 'admin') return { kind: 'admin' };

  const user = state.user;
  if (user?.id && user.role?.type === 'admin') return { kind: 'admin' };
  if (user?.id) return { kind: 'user', userId: user.id };

  return { kind: 'anonymous' };
};

export const hostAttributes = (): Attributes => strapi.contentType(ASSET_MODEL as any)?.attributes ?? {};

// Owner = user behind the profile that owns the content the asset is attached to,
// else the uploader stamped by the host app on a not yet attached upload
export const ownerUserIdOf = (asset: any): number | null => {
  for (const relation of CONTENT_RELATIONS) {
    const userId = asset?.[relation]?.profile?.user?.id;
    if (userId) return userId;
  }

  const profileUserId = asset?.profile?.user?.id;
  if (profileUserId) return profileUserId;

  const uploader = Number(asset?.uploader_user_id);
  return Number.isInteger(uploader) && uploader > 0 ? uploader : null;
};

// Filter form of ownerUserIdOf. null = the schema has nothing to own by → list nothing.
export const ownershipFilter = (userId: number, attributes: Attributes): Record<string, unknown> | null => {
  const clauses: Record<string, unknown>[] = [];

  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) clauses.push({ [relation]: { profile: { user: { id: { $eq: userId } } } } });
  }
  if ('profile' in attributes) clauses.push({ profile: { user: { id: { $eq: userId } } } });
  if ('uploader_user_id' in attributes) clauses.push({ uploader_user_id: { $eq: userId } });

  return clauses.length > 0 ? { $or: clauses } : null;
};

// db.query populate that is enough for ownerUserIdOf
export const ownerPopulate = (attributes: Attributes): Record<string, unknown> => {
  const populate: Record<string, unknown> = {};
  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) {
      populate[relation] = { populate: { profile: { populate: { user: { select: ['id'] } } } } };
    }
  }
  if ('profile' in attributes) populate.profile = { populate: { user: { select: ['id'] } } };
  return populate;
};

// The only populate a content-API caller ever gets: security fields of the attached content
export const contextPopulate = (attributes: Attributes): Record<string, unknown> => {
  const populate: Record<string, unknown> = {};
  for (const relation of CONTENT_RELATIONS) {
    if (relation in attributes) {
      populate[relation] = { fields: [...SECURITY_FIELDS], populate: { profile: { fields: [...SECURITY_FIELDS] } } };
    }
  }
  if ('profile' in attributes) populate.profile = { fields: [...SECURITY_FIELDS] };
  return populate;
};

// blocked must be exactly false, like the host's `blocked: { $eq: false }`: a row without a value is not open
const isOpen = (row: any): boolean => row?.visibility === 'public' && row?.blocked === false;

// Same rule as the host app's public-content-filter: public, not blocked, not deleted,
// verified when required; content additionally needs a public, not blocked profile.
export const isPubliclyVisible = (entity: any, kind: 'content' | 'profile', requireVerified: boolean): boolean => {
  if (!entity || !isOpen(entity) || entity.deleted_at) return false;
  if (requireVerified && entity.verified !== true) return false;
  return kind === 'profile' ? true : isOpen(entity.profile);
};

const pick = (source: any, keys: readonly string[]): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    if (source && key in source) result[key] = source[key];
  }
  return result;
};

const toSecurityContext = (entity: any): Record<string, unknown> => ({
  ...pick(entity, SECURITY_FIELDS),
  ...(entity?.profile ? { profile: pick(entity.profile, SECURITY_FIELDS) } : {}),
});

// What an anonymous caller (or a non-owner) may see of an asset
export const toPublicAsset = (asset: any, context: Record<string, unknown>): Record<string, unknown> => ({
  ...pick(asset, PUBLIC_ASSET_FIELDS),
  ...context,
});

// Owner view of a list item: the full row with the fixed context, minus hidden keys
export const toOwnerAsset = (asset: any): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...asset };
  for (const key of HIDDEN_KEYS) delete result[key];
  return result;
};

// Owner view of a single row: scalars only (same shape the endpoints returned before)
export const toOwnerRow = (asset: any): Record<string, unknown> => {
  const result = toOwnerAsset(asset);
  for (const relation of OWNER_RELATIONS) delete result[relation];
  return result;
};

// Looks up the published content/profile an asset is attached to (content side, explicit status,
// like the sign gate) and returns the relations a public caller may know about. Empty = not public.
export const resolvePublicContext = async (
  assetDocumentId: string,
  attributes: Attributes,
  requireVerified: boolean
): Promise<Record<string, unknown>> => {
  const context: Record<string, unknown> = {};

  for (const relation of OWNER_RELATIONS) {
    if (!(relation in attributes)) continue;
    const isProfile = relation === 'profile';

    try {
      const entity = await (strapi.documents as any)(`api::${relation}.${relation}`).findFirst({
        status: 'published',
        filters: { mux_asset: { documentId: { $eq: assetDocumentId } } },
        fields: [...SECURITY_FIELDS, 'deleted_at'],
        ...(isProfile ? {} : { populate: { profile: { fields: [...SECURITY_FIELDS] } } }),
      });

      if (isPubliclyVisible(entity, isProfile ? 'profile' : 'content', requireVerified)) {
        context[relation] = toSecurityContext(entity);
      }
    } catch (error) {
      // Unknown attribute in a host schema, or a failed lookup: treat as not visible
      strapi.log.warn(`[mux-video-uploader] public visibility lookup failed for ${relation}`);
    }
  }

  return context;
};
