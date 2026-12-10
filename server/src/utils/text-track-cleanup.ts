import { TEXT_TRACK_MODEL, TEXT_TRACK_PASSTHROUGH_PREFIX } from './types';

export const STALE_TEXT_TRACK_AGE_MS = 24 * 60 * 60 * 1000;

// Rows of generated captions have track_id and asset_id; the host app reads them. Never delete those.
const TEMPORARY_ONLY = { track_id: { $null: true }, asset_id: { $null: true } };

export const storedTextTrackIdFromPassthrough = (passthrough: unknown): number | undefined => {
  if (typeof passthrough !== 'string' || !passthrough.startsWith(TEXT_TRACK_PASSTHROUGH_PREFIX)) return undefined;

  const raw = passthrough.slice(TEXT_TRACK_PASSTHROUGH_PREFIX.length);
  return /^\d{1,15}$/.test(raw) ? Number(raw) : undefined;
};

/** Mux reported the track ready or errored: it will not fetch the file again. */
export const deleteConfirmedTextTrack = async (data: { passthrough?: unknown } | undefined): Promise<boolean> => {
  const id = storedTextTrackIdFromPassthrough(data?.passthrough);
  if (id === undefined) return false;

  try {
    const { count } = await strapi.db.query(TEXT_TRACK_MODEL).deleteMany({ where: { id, ...TEMPORARY_ONLY } });
    return count > 0;
  } catch (error) {
    strapi.log.warn(`[mux-video-uploader] text track ${id}: temporary row not deleted (${(error as Error).message})`);
    return false;
  }
};

/** Rows whose signed URL expired long ago: uploads that never finished, rows from before 3.5.0. */
export const purgeStaleTextTracks = async (nowMs: number = Date.now()): Promise<number> => {
  const { count } = await strapi.db.query(TEXT_TRACK_MODEL).deleteMany({
    where: { ...TEMPORARY_ONLY, createdAt: { $lt: new Date(nowMs - STALE_TEXT_TRACK_AGE_MS) } },
  });
  return count;
};
