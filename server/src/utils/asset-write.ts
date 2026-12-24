import { isValidMuxId } from './asset-query';

// What a non-admin caller may set when creating a mux-asset row over the content API (D09-1, D09-1a).
// upload_id: the host app's upload fallback registers its own Mux direct upload, so polling by upload id
// and the video.upload.asset_created webhook can find the row. Everything else (asset/playback ids,
// signed, isReady, asset_data, compliance fields, relations, the uploader stamp) is written by the upload
// handlers, the webhooks and admins only.
export const CREATE_FIELDS = ['title', 'upload_id'] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Accepts the plain body and the Strapi client form { data: { … } }.
// A text title is trimmed; a title of another type and a sent upload_id are passed on as is, the caller validates them.
export const pickCreateData = (body: unknown): Record<string, unknown> => {
  const source = isPlainObject(body) ? body : {};
  const payload = isPlainObject(source.data) ? source.data : source;

  const data: Record<string, unknown> = {};
  if (payload.title !== undefined && payload.title !== null) {
    data.title = typeof payload.title === 'string' ? payload.title.trim() : payload.title;
  }
  if (payload.upload_id !== undefined && payload.upload_id !== null) data.upload_id = payload.upload_id;

  return data;
};

// D09-1b: the schema needs a title of 3 to 255 characters and mux-asset has no drafts, so it is checked on
// every create. Uploads often start before the user has typed a title: those rows get this placeholder,
// the host app renames the asset when the content is saved.
export const UNTITLED_ASSET_TITLE = 'Untitled upload';

// A sent title must be text of at most the schema's 255 characters; no title at all is fine
export const isValidAssetTitle = (title: unknown): boolean =>
  title === undefined || title === null || (typeof title === 'string' && title.length <= 255);

// Missing, blank or shorter than the schema's 3 characters → placeholder; otherwise the trimmed text
export const resolveAssetTitle = (title: unknown): string => {
  const text = typeof title === 'string' ? title.trim() : '';
  return text.length >= 3 ? text : UNTITLED_ASSET_TITLE;
};

// DF-603: a changed title follows the schema (3 to 255 characters after trimming). No title, null and ''
// leave the title unchanged (the admin UI sends no title when it was not touched); anything else → 400.
export type TitleUpdate = { ok: true; title: string | null } | { ok: false };
export const resolveTitleUpdate = (title: unknown): TitleUpdate => {
  if (title === undefined || title === null || title === '') return { ok: true, title: null };
  if (typeof title !== 'string') return { ok: false };
  const text = title.trim();
  return text.length >= 3 && text.length <= 255 ? { ok: true, title: text } : { ok: false };
};

// Mux upload ids have the same shape as the other Mux ids the plugin accepts
export const isValidUploadId = (value: unknown): value is string => isValidMuxId(value);

// Update rule (D09-3): the row carries the user who uploaded it; nobody else but an admin may change it
export const isUploader = (row: unknown, userId: number): boolean => {
  const stamped = Number((row as { uploader_user_id?: unknown } | null)?.uploader_user_id);
  return Number.isInteger(stamped) && stamped > 0 && stamped === userId;
};
