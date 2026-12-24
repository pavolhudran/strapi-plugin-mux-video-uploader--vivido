import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  queryAsset: vi.fn(),
  resolveMuxAsset: vi.fn(),
}));

vi.mock('../utils', () => ({ Config: { getConfig: mocks.getConfig }, getService: vi.fn() }));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: mocks.queryAsset,
  resolveMuxAsset: mocks.resolveMuxAsset,
}));
vi.mock('../utils/text-tracks', () => ({ storeTextTracks: vi.fn(), getMuxTextTrackUrl: vi.fn() }));

import controller from './mux';
import { MuxAssetNotFoundError } from '../utils/resolve-mux-asset';

const SECRET = 'secret-default';
const RAW = '{"type":"video.asset.something_else","data":{"id":"abc"}}';

const signedHeader = (secret: string, timestamp = Math.floor(Date.now() / 1000)) =>
  `t=${timestamp},v1=${crypto.createHmac('sha256', secret).update(`${timestamp}.${RAW}`).digest('hex')}`;

// raw = null simulates a host app without `includeUnparsed: true`
const makeCtx = (header: string | undefined, raw: string | null = RAW) => {
  const body: any = JSON.parse(RAW);
  if (raw !== null) body[Symbol.for('unparsedBody')] = raw;
  return {
    request: { body, headers: header === undefined ? {} : { 'mux-signature': header } },
    send: vi.fn(),
    status: 200,
    body: undefined as unknown,
  } as any;
};

describe('muxWebhookHandler signature verification', () => {
  let log: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    log = { warn: vi.fn(), error: vi.fn() };
    vi.stubGlobal('strapi', { log });
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: SECRET });
  });

  it('is marked signatureVerified', () => {
    expect((controller.muxWebhookHandler as any).signatureVerified).toBe(true);
  });

  it('processes a correctly signed event', async () => {
    const ctx = makeCtx(signedHeader(SECRET));
    await controller.muxWebhookHandler(ctx);
    expect(ctx.send).toHaveBeenCalledWith('ignored');
    expect(ctx.status).toBe(200);
  });

  it('accepts the second of two configured secrets', async () => {
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: `${SECRET},secret-ergobody` });
    const ctx = makeCtx(signedHeader('secret-ergobody'));
    await controller.muxWebhookHandler(ctx);
    expect(ctx.send).toHaveBeenCalledWith('ignored');
  });

  it('answers 401 without a header and does not process', async () => {
    const ctx = makeCtx(undefined);
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(401);
    expect(ctx.body).toEqual({ error: 'invalid_webhook_signature' });
    expect(ctx.send).not.toHaveBeenCalled();
  });

  it('answers 403 for a wrong signature and does not process', async () => {
    const ctx = makeCtx(signedHeader('wrong-secret'));
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(403);
    expect(ctx.body).toEqual({ error: 'invalid_webhook_signature' });
    expect(ctx.send).not.toHaveBeenCalled();
  });

  it('answers 403 when the raw body is not available', async () => {
    const ctx = makeCtx(signedHeader(SECRET), null);
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(403);
    expect(log.error).toHaveBeenCalled();
  });

  it('answers 403 when no secret is configured', async () => {
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: '' });
    const ctx = makeCtx(signedHeader(SECRET));
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(403);
    expect(log.error).toHaveBeenCalled();
  });

  // Strapi's ctx.send(data, status = 200) sets the status itself (@strapi/core koa.js)
  const strapiSend = (ctx: any) =>
    vi.fn((data: unknown, status = 200) => {
      ctx.body = data;
      ctx.status = status;
    });
  const readyEvent = (ctx: any) => {
    ctx.request.body.type = 'video.asset.ready';
    ctx.request.body.data = { id: 'abc', playback_ids: [{ id: 'pb' }], duration: 1, aspect_ratio: '16:9' };
  };

  it('answers 500 when writing a verified event fails, so Mux sends it again (DF-608)', async () => {
    const ctx = makeCtx(signedHeader(SECRET));
    ctx.send = strapiSend(ctx);
    readyEvent(ctx);
    mocks.resolveMuxAsset.mockResolvedValue({ id: 5 });
    mocks.queryAsset.mockRejectedValue(new Error('database down'));

    await controller.muxWebhookHandler(ctx);

    expect(ctx.status).toBe(500);
    expect(ctx.body).toEqual({ error: 'Webhook processing failed' });
    expect(log.error).toHaveBeenCalledWith('Webhook processing failed:', expect.any(Error));
  });

  it('answers 500 when the asset lookup fails, but skips an unknown asset with 200 (DF-608)', async () => {
    const failing = makeCtx(signedHeader(SECRET));
    failing.send = strapiSend(failing);
    readyEvent(failing);
    mocks.resolveMuxAsset.mockRejectedValueOnce(new Error('database down'));
    await controller.muxWebhookHandler(failing);
    expect(failing.status).toBe(500);

    const unknown = makeCtx(signedHeader(SECRET));
    unknown.send = strapiSend(unknown);
    readyEvent(unknown);
    mocks.resolveMuxAsset.mockRejectedValueOnce(new MuxAssetNotFoundError());
    await controller.muxWebhookHandler(unknown);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toBe('ignored');
    expect(mocks.queryAsset).not.toHaveBeenCalled();
  });

  it('warn mode logs and still processes an unsigned event', async () => {
    mocks.getConfig.mockResolvedValue({ webhookSigningSecret: SECRET, webhookSignatureMode: 'warn' });
    const ctx = makeCtx(signedHeader('wrong-secret'));
    await controller.muxWebhookHandler(ctx);
    expect(log.warn).toHaveBeenCalled();
    expect(ctx.send).toHaveBeenCalledWith('ignored');
  });
});
