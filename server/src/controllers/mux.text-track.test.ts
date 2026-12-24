import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getConfig: vi.fn(), queryAsset: vi.fn() }));

vi.mock('../utils', () => ({ Config: { getConfig: mocks.getConfig }, getService: vi.fn() }));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: mocks.queryAsset,
  resolveMuxAsset: vi.fn(),
}));
vi.mock('../utils/text-tracks', () => ({
  storeTextTracks: vi.fn(),
  getMuxTextTrackUrl: vi.fn(),
  storedTextTrackToMuxTrack: vi.fn(),
}));

import { resolveTextTrackKey, signTextTrack } from '../utils/text-track-signature';
import muxController from './mux';

const KEY = resolveTextTrackKey({ secretKey: 'mux-secret' });
const ROW = { id: 5, file: { contents: 'WEBVTT\n\n00:00.000 --> 00:01.000\nHi', type: 'text/vtt', name: 'en.vtt' } };

const makeCtx = (id: string, query: any = {}) => {
  const ctx: any = { params: { documentId: id }, query, set: vi.fn(), status: 200, body: undefined };
  ctx.notFound = vi.fn((message: string) => {
    ctx.status = 404;
    ctx.body = message;
  });
  return ctx;
};

const signedQuery = (id: number | string, nowMs = Date.now()) => {
  const { expires, signature } = signTextTrack(KEY, id, nowMs);
  return { expires: String(expires), signature };
};

describe('mux.textTrack (D09-5)', () => {
  beforeEach(() => {
    mocks.getConfig.mockReset().mockResolvedValue({ secretKey: 'mux-secret' });
    mocks.queryAsset.mockReset().mockResolvedValue(ROW);
  });

  it('serves the file for a valid signature', async () => {
    const ctx = makeCtx('5', signedQuery(5));
    await muxController.textTrack(ctx);
    expect(ctx.notFound).not.toHaveBeenCalled();
    expect(ctx.body).toBe(ROW.file.contents);
    expect(ctx.type).toBe('text/vtt; charset=utf-8');
  });

  it('answers 404 without a signature and does not read the row', async () => {
    const ctx = makeCtx('5');
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
    expect(ctx.body).toBe('mux-text-track.notFound');
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('answers 404 for an expired signature', async () => {
    const ctx = makeCtx('5', signedQuery(5, Date.now() - 3 * 60 * 60 * 1000));
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('answers 404 when the signature belongs to another row', async () => {
    const ctx = makeCtx('5', signedQuery(6));
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('answers 404 for a changed signature', async () => {
    const query = signedQuery(5);
    query.signature = (query.signature[0] === '0' ? '1' : '0') + query.signature.slice(1);
    const ctx = makeCtx('5', query);
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
  });

  it('answers the same 404 when the row is gone', async () => {
    mocks.queryAsset.mockResolvedValue(null);
    const ctx = makeCtx('5', signedQuery(5));
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
    expect(ctx.body).toBe('mux-text-track.notFound');
  });

  it('answers 404 when no secret is configured', async () => {
    mocks.getConfig.mockResolvedValue({});
    const ctx = makeCtx('5', signedQuery(5));
    await muxController.textTrack(ctx);
    expect(ctx.status).toBe(404);
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });
});
