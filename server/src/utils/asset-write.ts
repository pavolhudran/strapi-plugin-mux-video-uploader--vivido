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
// The title is kept only as text (trimmed); a sent upload_id is passed on as is, the caller validates it.
export const pickCreateData = (body: unknown): Record<string, unknown> => {
  const source = isPlainObject(body) ? body : {};
  const payload = isPlainObject(source.data) ? source.data : source;

  const data: Record<string, unknown> = {};
  if (typeof payload.title === 'string') data.title = payload.title.trim();
  if (payload.upload_id !== undefined && payload.upload_id !== null) data.upload_id = payload.upload_id;

  return data;
};

// Same limits as the schema (minLength 3, maxLength 255), checked here so the caller gets a 400
export const isValidAssetTitle = (title: unknown): title is string =>
  typeof title === 'string' && title.length >= 3 && title.length <= 255;

// Mux upload ids have the same shape as the other Mux ids the plugin accepts
export const isValidUploadId = (value: unknown): value is string => isValidMuxId(value);

// Update rule (D09-3): the row carries the user who uploaded it; nobody else but an admin may change it
export const isUploader = (row: unknown, userId: number): boolean => {
  const stamped = Number((row as { uploader_user_id?: unknown } | null)?.uploader_user_id);
  return Number.isInteger(stamped) && stamped > 0 && stamped === userId;
};
