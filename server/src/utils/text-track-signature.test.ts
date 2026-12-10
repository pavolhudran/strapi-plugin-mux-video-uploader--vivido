import { describe, expect, it } from 'vitest';

import {
  TEXT_TRACK_URL_TTL_SECONDS,
  isValidTextTrackSignature,
  resolveTextTrackKey,
  signTextTrack,
} from './text-track-signature';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const KEY = resolveTextTrackKey({ secretKey: 'mux-secret' });

describe('resolveTextTrackKey', () => {
  it('prefers textTrackSigningSecret over secretKey', () => {
    const own = resolveTextTrackKey({ textTrackSigningSecret: 'own', secretKey: 'mux-secret' });
    expect(own.equals(KEY)).toBe(false);
    expect(own.equals(resolveTextTrackKey({ textTrackSigningSecret: 'own' }))).toBe(true);
  });

  it('never returns the configured secret itself', () => {
    expect(KEY.equals(Buffer.from('mux-secret'))).toBe(false);
    expect(KEY).toHaveLength(32);
  });

  it('throws when no secret is configured', () => {
    expect(() => resolveTextTrackKey({ textTrackSigningSecret: '', secretKey: '' })).toThrow();
    expect(() => resolveTextTrackKey(undefined)).toThrow();
  });
});

describe('signTextTrack / isValidTextTrackSignature', () => {
  it('signs for two hours', () => {
    const { expires, signature } = signTextTrack(KEY, 5, NOW);
    expect(expires).toBe(Math.floor(NOW / 1000) + TEXT_TRACK_URL_TTL_SECONDS);
    expect(TEXT_TRACK_URL_TTL_SECONDS).toBe(7200);
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts its own signature until it expires', () => {
    const { expires, signature } = signTextTrack(KEY, 5, NOW);
    expect(isValidTextTrackSignature(KEY, '5', String(expires), signature, NOW)).toBe(true);
    expect(isValidTextTrackSignature(KEY, '5', String(expires), signature, expires * 1000 - 1)).toBe(true);
  });

  it('rejects an expired signature', () => {
    const { expires, signature } = signTextTrack(KEY, 5, NOW);
    expect(isValidTextTrackSignature(KEY, '5', String(expires), signature, expires * 1000)).toBe(false);
  });

  it('rejects a signature made for another row', () => {
    const { expires, signature } = signTextTrack(KEY, 6, NOW);
    expect(isValidTextTrackSignature(KEY, '5', String(expires), signature, NOW)).toBe(false);
  });

  it('rejects a later expiry with the old signature', () => {
    const { expires, signature } = signTextTrack(KEY, 5, NOW);
    expect(isValidTextTrackSignature(KEY, '5', String(expires + 3600), signature, NOW)).toBe(false);
  });

  it('rejects a signature made with another key', () => {
    const { expires, signature } = signTextTrack(resolveTextTrackKey({ secretKey: 'other' }), 5, NOW);
    expect(isValidTextTrackSignature(KEY, '5', String(expires), signature, NOW)).toBe(false);
  });

  it.each([
    [undefined, undefined],
    ['', ''],
    ['abc', 'a'.repeat(64)],
    ['1796817600', 'zz'],
    ['1796817600', 'A'.repeat(64)],
    [['1796817600', '1796817600'], 'a'.repeat(64)],
    ['1796817600', ['a'.repeat(64)]],
  ])('rejects malformed input %j / %j', (expires, signature) => {
    expect(isValidTextTrackSignature(KEY, '5', expires, signature, NOW)).toBe(false);
  });
});
