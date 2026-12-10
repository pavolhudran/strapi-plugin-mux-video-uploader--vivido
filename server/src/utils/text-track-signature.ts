import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Mux fetches a subtitle only after the upload has finished. A direct upload URL is valid
 * for one hour, so the signature has to live longer than that.
 */
export const TEXT_TRACK_URL_TTL_SECONDS = 2 * 60 * 60;

const KEY_LABEL = 'mux-text-track-url:v1';

export interface TextTrackSecretSource {
  textTrackSigningSecret?: string;
  secretKey?: string;
}

/** The signing key: derived, so the configured secret itself never signs anything. */
export const resolveTextTrackKey = (config: TextTrackSecretSource | undefined): Buffer => {
  const base = [config?.textTrackSigningSecret, config?.secretKey].find(
    (value) => typeof value === 'string' && value.length > 0
  );
  if (!base) throw new Error('No secret configured to sign text track URLs');
  return createHmac('sha256', base).update(KEY_LABEL).digest();
};

const sign = (key: Buffer, id: string, expires: number) =>
  createHmac('sha256', key).update(`${id}.${expires}`).digest('hex');

export const signTextTrack = (key: Buffer, id: string | number, nowMs: number = Date.now()) => {
  const expires = Math.floor(nowMs / 1000) + TEXT_TRACK_URL_TTL_SECONDS;
  return { expires, signature: sign(key, String(id), expires) };
};

export const isValidTextTrackSignature = (
  key: Buffer,
  id: string | number,
  expires: unknown,
  signature: unknown,
  nowMs: number = Date.now()
): boolean => {
  if (typeof expires !== 'string' || !/^\d{1,12}$/.test(expires)) return false;
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;

  const expiresAt = Number(expires);
  if (expiresAt * 1000 <= nowMs) return false;

  const expected = Buffer.from(sign(key, String(id), expiresAt), 'hex');
  const given = Buffer.from(signature, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
};
