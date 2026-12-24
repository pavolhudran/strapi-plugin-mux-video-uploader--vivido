import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  queryAsset: vi.fn(),
  resolveMuxAsset: vi.fn(),
  getAssetById: vi.fn(),
  signPlaybackId: vi.fn(),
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
vi.mock('../utils/text-tracks', () => ({ storeTextTracks: vi.fn(), getMuxTextTrackUrl: vi.fn() }));
vi.mock('../utils/text-track-cleanup', () => ({ deleteConfirmedTextTrack: vi.fn() }));

import controller from './mux';
import { MuxAssetNotFoundError } from '../utils/resolve-mux-asset';
import routes from '../routes/admin';

const DEFAULT_SECRET = 'wh-default';
const ERGO_SECRET = 'wh-ergo';
const CONFIG = {
  accessTokenId: 'tok-default',
  secretKey: 'sec-default',
  webhookSigningSecret: DEFAULT_SECRET,
  accounts: { ERGOBODY: { accessTokenId: 'tok-ergo', secretKey: 'sec-ergo', webhookSigningSecret: ERGO_SECRET } },
};

const event = (type: string, data: Record<string, unknown>) => JSON.stringify({ type, data });
const READY = event('video.asset.ready', { id: 'as-1', playback_ids: [{ id: 'pb-1' }], duration: 3 });

const signed = (secret: string, raw: string) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
};

const makeCtx = (raw: string, header: string | undefined, account?: string) => {
  const body: any = JSON.parse(raw);
  body[Symbol.for('unparsedBody')] = raw;
  return {
    request: { body, headers: header === undefined ? {} : { 'mux-signature': header } },
    params: account === undefined ? {} : { account },
    send: vi.fn(),
    status: 200,
    body: undefined as unknown,
  } as any;
};

let log: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  vi.clearAllMocks();
  log = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  vi.stubGlobal('strapi', { log });
  mocks.getConfig.mockResolvedValue(structuredClone(CONFIG));
  mocks.resolveMuxAsset.mockResolvedValue({ id: 11 });
  mocks.queryAsset.mockResolvedValue({ id: 11, updated: true });
});

describe('per-account webhooks (v3.6.0)', () => {
  it('accountsScoped marker is set on muxWebhookHandler (signatureVerified kept)', () => {
    expect((controller.muxWebhookHandler as any).accountsScoped).toBe(true);
    expect((controller.muxWebhookHandler as any).signatureVerified).toBe(true);
  });

  it('the route POST /mux-video-uploader/webhook-handler/:account exists next to the legacy path, both open', () => {
    const paths = routes.filter((route) => route.handler === 'mux.muxWebhookHandler');
    expect(paths.map((route) => [route.method, route.path, route.config])).toEqual([
      ['POST', '/mux-video-uploader/webhook-handler', { auth: false, prefix: false }],
      ['POST', '/mux-video-uploader/webhook-handler/:account', { auth: false, prefix: false }],
    ]);
  });

  it('POST …/webhook-handler/:account verifies only with that account webhook secret', async () => {
    const ok = makeCtx(READY, signed(ERGO_SECRET, READY), 'ERGOBODY');
    await controller.muxWebhookHandler(ok);
    expect(ok.status).toBe(200);
    expect(mocks.resolveMuxAsset).toHaveBeenCalledWith({ asset_id: 'as-1' }, 'ERGOBODY');
    expect(mocks.queryAsset).toHaveBeenCalledWith(expect.anything(), 11, 'update', expect.anything());

    vi.clearAllMocks();
    // A DEFAULT-signed event on the ERGOBODY path is refused
    const wrong = makeCtx(READY, signed(DEFAULT_SECRET, READY), 'ERGOBODY');
    await controller.muxWebhookHandler(wrong);
    expect(wrong.status).toBe(403);
    expect(wrong.body).toEqual({ error: 'invalid_webhook_signature' });
    expect(mocks.resolveMuxAsset).not.toHaveBeenCalled();
  });

  it('the DEFAULT path refuses another account secret even when the host still lists it in webhookSigningSecret', async () => {
    mocks.getConfig.mockResolvedValue({
      ...structuredClone(CONFIG),
      webhookSigningSecret: `${DEFAULT_SECRET},${ERGO_SECRET}`,
    });

    const ergo = makeCtx(READY, signed(ERGO_SECRET, READY), 'DEFAULT');
    await controller.muxWebhookHandler(ergo);
    expect(ergo.status).toBe(403);
    expect(mocks.queryAsset).not.toHaveBeenCalled();

    const own = makeCtx(READY, signed(DEFAULT_SECRET, READY), 'DEFAULT');
    await controller.muxWebhookHandler(own);
    expect(own.status).toBe(200);
    expect(mocks.resolveMuxAsset).toHaveBeenCalledWith({ asset_id: 'as-1' }, 'DEFAULT');
  });

  it('unknown account → 404, nothing verified or processed, the parameter is not echoed', async () => {
    for (const account of ['NOPE', 'not-a-key', 'creator:abc']) {
      const ctx = makeCtx(READY, signed(DEFAULT_SECRET, READY), account);
      await controller.muxWebhookHandler(ctx);
      expect(ctx.status).toBe(404);
      expect(ctx.body).toEqual({ error: 'unknown_mux_account' });
    }
    expect(mocks.resolveMuxAsset).not.toHaveBeenCalled();
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('a resolver account is reachable through its own path with its own secret', async () => {
    mocks.getConfig.mockResolvedValue({
      ...structuredClone(CONFIG),
      resolveAccount: async (key: string) =>
        key === 'creator:abc' ? { accessTokenId: 't', secretKey: 's', webhookSigningSecret: 'wh-creator' } : null,
    });
    const ctx = makeCtx(READY, signed('wh-creator', READY), 'creator:abc');
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(200);
    expect(mocks.resolveMuxAsset).toHaveBeenCalledWith({ asset_id: 'as-1' }, 'creator:abc');
  });

  it('an account without a webhook secret refuses like a missing secret (403, logged as config failure)', async () => {
    mocks.getConfig.mockResolvedValue({
      ...structuredClone(CONFIG),
      accounts: { ERGOBODY: { accessTokenId: 'tok-ergo', secretKey: 'sec-ergo' } },
    });
    const ctx = makeCtx(READY, signed(ERGO_SECRET, READY), 'ERGOBODY');
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(403);
    expect(log.error).toHaveBeenCalled();
  });

  it('the legacy path verifies with every configured secret and processes as the account of the matched secret', async () => {
    const ergo = makeCtx(READY, signed(ERGO_SECRET, READY));
    await controller.muxWebhookHandler(ergo);
    expect(ergo.status).toBe(200);
    expect(mocks.resolveMuxAsset).toHaveBeenLastCalledWith({ asset_id: 'as-1' }, 'ERGOBODY');

    const own = makeCtx(READY, signed(DEFAULT_SECRET, READY));
    await controller.muxWebhookHandler(own);
    expect(mocks.resolveMuxAsset).toHaveBeenLastCalledWith({ asset_id: 'as-1' }, 'DEFAULT');
  });

  it('legacy path, account secret still in the legacy list too: processed as that account', async () => {
    mocks.getConfig.mockResolvedValue({
      ...structuredClone(CONFIG),
      webhookSigningSecret: `${DEFAULT_SECRET},${ERGO_SECRET}`,
    });
    const ctx = makeCtx(READY, signed(ERGO_SECRET, READY));
    await controller.muxWebhookHandler(ctx);
    expect(mocks.resolveMuxAsset).toHaveBeenLastCalledWith({ asset_id: 'as-1' }, 'ERGOBODY');
  });

  it('legacy config (no accounts): every secret of the list is DEFAULT, as in v3.5.1', async () => {
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: `${DEFAULT_SECRET},${ERGO_SECRET}` });
    const ctx = makeCtx(READY, signed(ERGO_SECRET, READY));
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(200);
    expect(mocks.resolveMuxAsset).toHaveBeenLastCalledWith({ asset_id: 'as-1' }, 'DEFAULT');
  });

  it('the Mux calls of a webhook use the verified account', async () => {
    mocks.getAssetById.mockResolvedValue({ id: 'as-1', tracks: [] });
    const raw = event('video.asset.static_rendition.ready', { asset_id: 'as-1' });
    const ctx = makeCtx(raw, signed(ERGO_SECRET, raw), 'ERGOBODY');
    await controller.muxWebhookHandler(ctx);
    expect(mocks.resolveMuxAsset).toHaveBeenCalledWith({ asset_id: 'as-1' }, 'ERGOBODY');
    expect(mocks.getAssetById).toHaveBeenCalledWith('as-1', 'ERGOBODY');
  });

  it('a row of another account is never updated: no row in the verified account → ignored', async () => {
    mocks.resolveMuxAsset.mockRejectedValue(new MuxAssetNotFoundError());
    const ctx = makeCtx(READY, signed(ERGO_SECRET, READY), 'ERGOBODY');
    await controller.muxWebhookHandler(ctx);
    expect(ctx.send).toHaveBeenCalledWith('ignored');
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('video.live_stream.* events stay ignored (the host has its own live endpoint)', async () => {
    for (const type of ['video.live_stream.active', 'video.live_stream.idle', 'video.live_stream.disabled']) {
      const raw = event(type, { id: 'ls-1', stream_key: 'must-not-matter' });
      const ctx = makeCtx(raw, signed(ERGO_SECRET, raw), 'ERGOBODY');
      await controller.muxWebhookHandler(ctx);
      expect(ctx.send).toHaveBeenCalledWith('ignored');
    }
    expect(mocks.resolveMuxAsset).not.toHaveBeenCalled();
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('logs never carry a secret', async () => {
    const ctx = makeCtx(READY, signed('wrong', READY), 'ERGOBODY');
    await controller.muxWebhookHandler(ctx);
    const logged = JSON.stringify([...log.warn.mock.calls, ...log.error.mock.calls, ...log.info.mock.calls]);
    for (const secret of [DEFAULT_SECRET, ERGO_SECRET, 'sec-default', 'sec-ergo']) {
      expect(logged).not.toContain(secret);
    }
  });
});
