import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  queryAsset: vi.fn(),
  resolveMuxAsset: vi.fn(),
  getAssetById: vi.fn(),
  signPlaybackId: vi.fn(),
  storeTextTracks: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock('../utils', () => ({
  Config: { getConfig: mocks.getConfig },
  getService: () => ({ getAssetById: mocks.getAssetById, signPlaybackId: mocks.signPlaybackId }),
}));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: mocks.queryAsset,
  resolveMuxAsset: mocks.resolveMuxAsset,
}));
vi.mock('../utils/text-tracks', () => ({
  storeTextTracks: mocks.storeTextTracks,
  getMuxTextTrackUrl: ({ track }: any) => `https://example.test/${track.id}.vtt`,
}));
vi.mock('../utils/text-track-cleanup', () => ({ deleteConfirmedTextTrack: vi.fn() }));

import controller from './mux';

const SECRET = 'wh-default';
const RAW = JSON.stringify({ type: 'video.asset.track.ready', data: { id: 'tr-2', asset_id: 'as-1' } });

const signed = () => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', SECRET).update(`${t}.${RAW}`).digest('hex')}`;
};

const makeCtx = () => {
  const body: any = JSON.parse(RAW);
  body[Symbol.for('unparsedBody')] = RAW;
  return {
    request: { body, headers: { 'mux-signature': signed() } },
    params: {},
    send: vi.fn(),
    status: 200,
    body: undefined as unknown,
  } as any;
};

const track = (id: string) => ({
  id,
  type: 'text',
  text_type: 'subtitles',
  status: 'ready',
  text_source: 'generated_vod',
  name: `English ${id}`,
  language_code: 'en',
});

describe('video.asset.track.ready stores each generated track once (DF-665)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('strapi', {
      log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
      db: { query: () => ({ findMany: mocks.findMany }) },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => 'WEBVTT', headers: { get: () => null } }))
    );
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: SECRET });
    mocks.resolveMuxAsset.mockResolvedValue({ id: 4, playback_id: 'pb-1', signed: false });
    mocks.getAssetById.mockResolvedValue({ id: 'as-1', tracks: [track('tr-1'), track('tr-2')] });
    mocks.queryAsset.mockResolvedValue({ id: 4 });
  });

  it('stores only the track that has no row yet', async () => {
    mocks.findMany.mockResolvedValue([{ track_id: 'tr-1' }]);

    await controller.muxWebhookHandler(makeCtx());

    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { track_id: { $in: ['tr-1', 'tr-2'] } },
      select: ['track_id'],
    });
    expect(mocks.storeTextTracks).toHaveBeenCalledTimes(1);
    expect(mocks.storeTextTracks.mock.calls[0][0].map((row: any) => row.track_id)).toEqual(['tr-2']);
  });

  it('stores nothing when every ready track already has a row, and still updates the asset', async () => {
    mocks.findMany.mockResolvedValue([{ track_id: 'tr-1' }, { track_id: 'tr-2' }]);
    const ctx = makeCtx();

    await controller.muxWebhookHandler(ctx);

    expect(mocks.storeTextTracks).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.queryAsset).toHaveBeenCalledWith(expect.anything(), 4, 'update', expect.anything());
  });

  it('stores both tracks the first time', async () => {
    mocks.findMany.mockResolvedValue([]);

    await controller.muxWebhookHandler(makeCtx());

    expect(mocks.storeTextTracks.mock.calls[0][0].map((row: any) => row.track_id)).toEqual(['tr-1', 'tr-2']);
  });
});
