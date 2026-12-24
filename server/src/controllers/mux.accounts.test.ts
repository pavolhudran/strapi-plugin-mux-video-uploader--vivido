import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  service: {
    getDirectUploadUrl: vi.fn(),
    createRemoteAsset: vi.fn(),
    signPlaybackId: vi.fn(),
    deleteAsset: vi.fn(),
    getAssetByUploadId: vi.fn(),
    getAssetById: vi.fn(),
  },
  storeTextTracks: vi.fn(),
  queryAsset: vi.fn(),
  resolveMuxAsset: vi.fn(),
  create: vi.fn(),
  findOne: vi.fn(),
}));

vi.mock('../utils', () => ({ Config: { getConfig: mocks.getConfig }, getService: () => mocks.service }));
vi.mock('../utils/config', () => ({ getConfig: mocks.getConfig }));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: mocks.queryAsset,
  resolveMuxAsset: mocks.resolveMuxAsset,
}));
vi.mock('../utils/text-tracks', () => ({
  storeTextTracks: mocks.storeTextTracks,
  getMuxTextTrackUrl: vi.fn(),
  storedTextTrackToMuxTrack: vi.fn(),
}));

import muxController from './mux';

const SECRETS = {
  accessTokenId: 'tok-default',
  secretKey: 'sec-default',
  playbackSigningId: 'sig-default',
  playbackSigningSecret: 'sigsec-default',
};
const ERGOBODY = { accessTokenId: 'tok-ergo', secretKey: 'sec-ergo', playbackSigningSecret: 'sigsec-ergo' };

let attributes: Record<string, unknown>;

const makeCtx = (body: unknown, state: Record<string, unknown> = {}) =>
  ({
    request: { body, header: { origin: 'https://app.test' }, host: 'api.test' },
    params: {},
    query: {},
    state,
    status: 200,
    body: undefined as unknown,
    send: vi.fn(),
    badRequest: vi.fn(),
    notFound: vi.fn(),
    unauthorized: vi.fn(),
    forbidden: vi.fn(),
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  attributes = {};
  mocks.getConfig.mockResolvedValue({ ...SECRETS, uploadCorsOrigins: 'https://app.test', accounts: { ERGOBODY } });
  mocks.service.getDirectUploadUrl.mockResolvedValue({ id: 'up-1' });
  mocks.service.createRemoteAsset.mockResolvedValue({ id: 'as-1' });
  mocks.service.signPlaybackId.mockResolvedValue({ token: 't' });
  mocks.service.deleteAsset.mockResolvedValue(true);
  mocks.storeTextTracks.mockResolvedValue([]);
  mocks.create.mockResolvedValue({ id: 1 });
  (globalThis as any).strapi = {
    documents: () => ({ create: mocks.create }),
    db: { query: () => ({ findOne: mocks.findOne }) },
    contentType: () => ({ attributes }),
    log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  };
});

describe('uploads take the host account (ctx.state.muxAccount)', () => {
  it('without ctx.state.muxAccount: DEFAULT, and the row gets no mux_account (v3.5.1 row)', async () => {
    attributes = { mux_account: { type: 'string' } };
    await muxController.postDirectUpload(makeCtx({ upload_type: 'file', title: 'Video' }));

    expect(mocks.service.getDirectUploadUrl).toHaveBeenCalledWith(expect.objectContaining({ account: 'DEFAULT' }));
    expect(mocks.create.mock.calls[0][0].data).not.toHaveProperty('mux_account');
  });

  it('getDirectUploadUrl uses ctx.state.muxAccount and the new row stores mux_account', async () => {
    attributes = { mux_account: { type: 'string' } };
    const ctx = makeCtx({ upload_type: 'file', title: 'Video' }, { muxAccount: 'ERGOBODY' });
    await muxController.postDirectUpload(ctx);

    expect(mocks.service.getDirectUploadUrl).toHaveBeenCalledWith(expect.objectContaining({ account: 'ERGOBODY' }));
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ upload_id: 'up-1', mux_account: 'ERGOBODY' }),
    });
    expect(ctx.send).toHaveBeenCalledWith({ id: 'up-1' });
  });

  it('createRemoteAsset uses ctx.state.muxAccount and the new row stores mux_account', async () => {
    attributes = { mux_account: { type: 'string' } };
    const ctx = makeCtx({ upload_type: 'url', url: 'https://files.test/v.mp4' }, { muxAccount: 'ERGOBODY' });
    await muxController.postRemoteUpload(ctx);

    expect(mocks.service.createRemoteAsset).toHaveBeenCalledWith(expect.objectContaining({ account: 'ERGOBODY' }));
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ asset_id: 'as-1', mux_account: 'ERGOBODY' }),
    });
  });

  it('a host type without the attribute never gets mux_account written', async () => {
    await muxController.postDirectUpload(makeCtx({ upload_type: 'file' }, { muxAccount: 'ERGOBODY' }));
    expect(mocks.create.mock.calls[0][0].data).not.toHaveProperty('mux_account');
  });

  it('an unknown or invalid account answers 503 mux_account_not_configured before Mux or the database is touched', async () => {
    for (const muxAccount of ['NOPE', 'not a key', 42]) {
      const ctx = makeCtx({ upload_type: 'file' }, { muxAccount });
      await muxController.postDirectUpload(ctx);
      expect(ctx.status).toBe(503);
      expect(ctx.body).toEqual({
        data: null,
        error: {
          status: 503,
          name: 'ServiceUnavailableError',
          message: 'Video upload service unavailable',
          details: { code: 'mux_account_not_configured' },
        },
      });
      expect(JSON.stringify(ctx.body)).not.toMatch(/tok-|sec-|sig/);
    }
    expect(mocks.service.getDirectUploadUrl).not.toHaveBeenCalled();
    expect(mocks.storeTextTracks).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('a Mux failure still answers 502 mux_upload_failed', async () => {
    mocks.service.createRemoteAsset.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }));
    const ctx = makeCtx({ upload_type: 'url', url: 'https://files.test/v.mp4' }, { muxAccount: 'ERGOBODY' });
    await muxController.postRemoteUpload(ctx);
    expect(ctx.status).toBe(502);
    expect((ctx.body as any).error.details.code).toBe('mux_upload_failed');
  });
});

describe('signMuxPlaybackId signs with the account of the asset row it found (gate unchanged)', () => {
  const sign = (state: Record<string, unknown> = {}) => {
    const ctx = makeCtx(undefined, state);
    ctx.params = { documentId: 'pb-1' };
    ctx.query = { type: 'thumbnail' };
    return ctx;
  };

  it('row with mux_account → that account', async () => {
    mocks.findOne.mockResolvedValue({ id: 1, documentId: 'd1', playback_id: 'pb-1', mux_account: 'ERGOBODY' });
    const ctx = sign();
    await muxController.signMuxPlaybackId(ctx);
    expect(mocks.service.signPlaybackId).toHaveBeenCalledWith('pb-1', 'thumbnail', 'ERGOBODY');
    expect(ctx.send).toHaveBeenCalledWith({ token: 't' });
  });

  it('row without mux_account → DEFAULT', async () => {
    mocks.findOne.mockResolvedValue({ id: 1, documentId: 'd1', playback_id: 'pb-1' });
    await muxController.signMuxPlaybackId(sign());
    expect(mocks.service.signPlaybackId).toHaveBeenCalledWith('pb-1', 'thumbnail', 'DEFAULT');
  });

  it('the account is configured nowhere → 503, nothing signed with another key', async () => {
    mocks.findOne.mockResolvedValue({ id: 1, documentId: 'd1', playback_id: 'pb-1', mux_account: 'GONE' });
    const { AccountNotConfiguredError } = await import('../utils/accounts');
    mocks.service.signPlaybackId.mockRejectedValue(new AccountNotConfiguredError('GONE'));
    const ctx = sign();
    await muxController.signMuxPlaybackId(ctx);
    expect(ctx.status).toBe(503);
    expect(ctx.body).toEqual({
      data: null,
      error: { status: 503, name: 'ServiceUnavailableError', message: 'mux_account_not_configured' },
    });
    expect(ctx.send).not.toHaveBeenCalled();
  });

  it('the entitlement gate still runs before signing', async () => {
    attributes = { lesson: { type: 'relation' } };
    mocks.findOne.mockResolvedValue({ id: 1, documentId: 'd1', playback_id: 'pb-1', mux_account: 'ERGOBODY' });
    (globalThis as any).strapi.documents = () => ({
      findFirst: vi.fn(async ({ status }: any) =>
        status === 'published' ? { documentId: 'l1', pricing: ['paid'], profile: { user: { id: 9 } } } : null
      ),
    });
    const ctx = sign();
    ctx.query = { type: 'video' };
    await muxController.signMuxPlaybackId(ctx);
    expect(ctx.unauthorized).toHaveBeenCalled();
    expect(mocks.service.signPlaybackId).not.toHaveBeenCalled();
  });
});

describe('deleteMuxAsset deletes on Mux with the account of the row', () => {
  it('passes accountOfAsset(row)', async () => {
    mocks.queryAsset
      .mockResolvedValueOnce({ id: 1, asset_id: 'as-9', upload_id: 'up-9', mux_account: 'ERGOBODY' })
      .mockResolvedValueOnce({ id: 1 });
    const ctx = makeCtx({});
    ctx.params = { documentId: 'doc-1' };
    ctx.query = { delete_on_mux: 'true' };
    await muxController.deleteMuxAsset(ctx);
    expect(mocks.service.deleteAsset).toHaveBeenCalledWith('as-9', 'ERGOBODY');
    expect(ctx.send).toHaveBeenCalledWith({ success: true, deletedOnMux: true });
  });
});
