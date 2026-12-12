/**
 * Backward compatibility of v3.6.0: a host with the v3.5.1 config (no `accounts`, no `resolveAccount`)
 * and a mux-asset type WITHOUT `mux_account` gets exactly the v3.5.1 behaviour — one Mux client from the
 * top-level credentials, the top-level signing key, rows written without an account, webhook lookups with
 * the plain filters, every secret of the comma list accepted on the legacy path.
 * Real service, real account registry, real row lookup; only the Mux SDK and Strapi are stubbed.
 */
import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const clients: any[] = [];
  const MuxMock = vi.fn().mockImplementation(function (this: any, options: any) {
    this.options = options;
    this.video = {
      uploads: { create: vi.fn(async () => ({ id: 'up-1' })) },
      assets: {
        create: vi.fn(async () => ({ id: 'as-1' })),
        retrieve: vi.fn(async (id: string) => ({ id, tracks: [] })),
        delete: vi.fn(async () => undefined),
        list: vi.fn(async () => ({ data: [] })),
      },
    };
    this.jwt = { signPlaybackId: vi.fn(async () => 'jwt') };
    clients.push(this);
  });

  const config: Record<string, unknown> = {};
  const create = vi.fn(async () => ({ id: 1 }));
  const findMany = vi.fn(async () => [{ id: 11 }]);
  const findOne = vi.fn();
  const update = vi.fn(async () => ({ id: 11 }));
  const service: Record<string, any> = {};

  (globalThis as any).strapi = {
    config: { get: () => config, server: { url: 'https://api.test' } },
    // v3.5.1 host: the extended mux-asset type has no mux_account attribute
    contentType: () => ({ attributes: { title: {}, upload_id: {}, asset_id: {}, playback_id: {} } }),
    plugin: () => ({ service: () => service }),
    documents: () => ({ create, update }),
    db: { query: () => ({ findMany, findOne, update }) },
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  };

  return { MuxMock, clients, config, create, findMany, findOne, update, service };
});

vi.mock('@mux/mux-node', () => ({ default: h.MuxMock }));

import muxServiceFactory, { resetMuxClients } from './services/mux';
import controller from './controllers/mux';
import config from './config';

const V351_CONFIG = {
  accessTokenId: 'tok-default',
  secretKey: 'sec-default',
  playbackSigningId: 'sig-default',
  playbackSigningSecret: 'sigsec-default',
  // the host joins the secrets of its two Mux environments, as with v3.4.2+
  webhookSigningSecret: 'wh-default,wh-ergo',
  webhookSignatureMode: 'enforce',
  uploadCorsOrigins: 'https://app.test',
};

const ctxOf = (extra: Record<string, unknown>) =>
  ({
    request: { header: { origin: 'https://app.test' }, host: 'api.test', headers: {} },
    params: {},
    query: {},
    status: 200,
    body: undefined,
    send: vi.fn(),
    badRequest: vi.fn(),
    notFound: vi.fn(),
    unauthorized: vi.fn(),
    forbidden: vi.fn(),
    ...extra,
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  h.clients.length = 0;
  resetMuxClients();
  for (const key of Object.keys(h.config)) delete h.config[key];
  Object.assign(h.config, { ...config.default, ...V351_CONFIG });
  Object.assign(h.service, muxServiceFactory());
});

describe('v3.6.0 with a v3.5.1 config and host behaves like v3.5.1', () => {
  it('the v3.5.1 config passes the validator with the new defaults merged in', () => {
    expect(() => config.validator(h.config as any)).not.toThrow();
  });

  it('direct upload: one client from the top-level credentials, row without mux_account', async () => {
    const ctx = ctxOf({
      request: {
        body: { upload_type: 'file', title: 'Video' },
        header: { origin: 'https://app.test' },
        host: 'api.test',
      },
    });
    await controller.postDirectUpload(ctx);

    expect(h.MuxMock).toHaveBeenCalledTimes(1);
    expect(h.MuxMock.mock.calls[0][0]).toMatchObject({ tokenId: 'tok-default', tokenSecret: 'sec-default' });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect((h.create.mock.calls[0] as any)[0].data).toEqual(
      expect.objectContaining({ title: 'Video', upload_id: 'up-1' })
    );
    expect((h.create.mock.calls[0] as any)[0].data).not.toHaveProperty('mux_account');
    expect(ctx.send).toHaveBeenCalledWith({ id: 'up-1' });
  });

  it('remote upload: same client, row without mux_account', async () => {
    const ctx = ctxOf({
      request: { body: { upload_type: 'url', url: 'https://files.test/v.mp4' }, header: {}, host: 'api.test' },
    });
    await controller.postRemoteUpload(ctx);
    expect(h.MuxMock.mock.calls[0][0]).toMatchObject({ tokenId: 'tok-default' });
    expect((h.create.mock.calls[0] as any)[0].data).not.toHaveProperty('mux_account');
  });

  it('sign: the top-level signing key, 1 day', async () => {
    h.findOne.mockResolvedValue({ id: 1, documentId: 'd1', playback_id: 'pb-1' });
    const ctx = ctxOf({ params: { documentId: 'pb-1' }, query: { type: 'thumbnail' } });
    await controller.signMuxPlaybackId(ctx);

    expect(h.clients[0].jwt.signPlaybackId).toHaveBeenCalledWith('pb-1', {
      keyId: 'sig-default',
      keySecret: 'sigsec-default',
      expiration: '1d',
      type: 'thumbnail',
      params: { width: '512' },
    });
    expect(ctx.send).toHaveBeenCalledWith({ token: 'jwt' });
  });

  it('webhook on the legacy path: both secrets of the list accepted, rows looked up with the plain filters', async () => {
    for (const secret of ['wh-default', 'wh-ergo']) {
      h.findMany.mockClear();
      const raw = JSON.stringify({ type: 'video.asset.ready', data: { id: 'as-1', playback_ids: [{ id: 'pb' }] } });
      const t = Math.floor(Date.now() / 1000);
      const signature = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
      const body: any = JSON.parse(raw);
      body[Symbol.for('unparsedBody')] = raw;
      const ctx = ctxOf({ request: { body, headers: { 'mux-signature': `t=${t},v1=${signature}` } } });

      await controller.muxWebhookHandler(ctx);

      expect(ctx.status).toBe(200);
      expect(h.findMany).toHaveBeenCalledWith({ filters: { asset_id: 'as-1' } });
      expect(h.update).toHaveBeenCalled();
    }
  });

  it('webhook with a wrong secret: 403 as before', async () => {
    const raw = JSON.stringify({ type: 'video.asset.ready', data: { id: 'as-1' } });
    const t = Math.floor(Date.now() / 1000);
    const signature = crypto.createHmac('sha256', 'other').update(`${t}.${raw}`).digest('hex');
    const body: any = JSON.parse(raw);
    body[Symbol.for('unparsedBody')] = raw;
    const ctx = ctxOf({ request: { body, headers: { 'mux-signature': `t=${t},v1=${signature}` } } });
    await controller.muxWebhookHandler(ctx);
    expect(ctx.status).toBe(403);
    expect(ctx.body).toEqual({ error: 'invalid_webhook_signature' });
  });
});
