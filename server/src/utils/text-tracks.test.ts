import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const create = vi.fn();
  const signTextTrack = vi.fn();
  (globalThis as any).strapi = {
    config: { server: { url: 'https://api.example.com' } },
    entityService: { create },
    plugin: () => ({ service: () => ({ signTextTrack }) }),
  };
  return { create, signTextTrack };
});

import { storeTextTracks, storedTextTrackToMuxTrack } from './text-tracks';

const TRACK = {
  name: 'English',
  language_code: 'en',
  closed_captions: false,
  file: { contents: 'WEBVTT', type: 'text/vtt', name: 'en.vtt', size: 6 },
} as any;

describe('text track URLs (D09-5)', () => {
  beforeEach(() => {
    h.create.mockReset().mockResolvedValue({ id: 5 });
    h.signTextTrack.mockReset().mockResolvedValue({ expires: 1796817600, signature: 'ab'.repeat(32) });
  });

  it('storeTextTracks returns the row id with its signature', async () => {
    const [stored] = await storeTextTracks([TRACK]);
    expect(h.signTextTrack).toHaveBeenCalledWith(5);
    expect(stored).toMatchObject({ id: 5, expires: 1796817600, signature: 'ab'.repeat(32), name: 'English' });
  });

  it('the Mux track gets the signed URL and the row id as passthrough', async () => {
    const [stored] = await storeTextTracks([TRACK]);
    const muxTrack = storedTextTrackToMuxTrack(stored);
    expect(muxTrack.url).toBe(
      `https://api.example.com/mux-video-uploader/mux-text-tracks/5?expires=1796817600&signature=${'ab'.repeat(32)}`
    );
    expect(muxTrack.passthrough).toBe('mtt:5');
  });

  it('a track without a signature gets a URL without query (the handler answers 404 to it)', () => {
    const muxTrack = storedTextTrackToMuxTrack({ ...TRACK, id: 9 });
    expect(muxTrack.url).toBe('https://api.example.com/mux-video-uploader/mux-text-tracks/9');
  });
});
