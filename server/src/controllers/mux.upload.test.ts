import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  getDirectUploadUrl: vi.fn(),
  createRemoteAsset: vi.fn(),
  storeTextTracks: vi.fn(),
  create: vi.fn(),
}));

vi.mock('../utils', () => ({
  Config: { getConfig: mocks.getConfig },
  getService: () => ({ getDirectUploadUrl: mocks.getDirectUploadUrl, createRemoteAsset: mocks.createRemoteAsset }),
}));
vi.mock('../utils/resolve-mux-asset', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/resolve-mux-asset')>()),
  queryAsset: vi.fn(),
  resolveMuxAsset: vi.fn(),
}));
vi.mock('../utils/text-tracks', () => ({
  storeTextTracks: mocks.storeTextTracks,
  getMuxTextTrackUrl: vi.fn(),
  storedTextTrackToMuxTrack: vi.fn(),
}));

import muxController from './mux';

const makeCtx = (body: unknown) => {
  const ctx: any = {
    request: { body, header: { origin: 'https://app.test' }, host: 'api.test' },
    params: {},
    query: {},
    send: vi.fn(),
    badRequest: vi.fn(),
  };
  return ctx;
};

const storedTitle = () => mocks.create.mock.calls[0][0].data.title;

describe('upload handlers store a usable title (D09-1b)', () => {
  beforeEach(() => {
    mocks.getConfig.mockReset().mockResolvedValue({ uploadCorsOrigins: 'https://app.test' });
    mocks.getDirectUploadUrl.mockReset().mockResolvedValue({ id: 'up-1', url: 'https://storage.test/up-1' });
    mocks.createRemoteAsset.mockReset().mockResolvedValue({ id: 'as-1' });
    mocks.storeTextTracks.mockReset().mockResolvedValue([]);
    mocks.create.mockReset().mockResolvedValue({ id: 1 });
    (globalThis as any).strapi = {
      documents: () => ({ create: mocks.create }),
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    };
  });

  describe('postDirectUpload', () => {
    it('falls back to the placeholder for a missing, blank or too short title', async () => {
      for (const extra of [{}, { title: '' }, { title: '   ' }, { title: 'ab' }]) {
        mocks.create.mockClear();
        await muxController.postDirectUpload(makeCtx({ upload_type: 'file', ...extra }));
        expect(storedTitle()).toBe('Untitled upload');
      }
    });

    it('keeps a usable title, trimmed', async () => {
      const ctx = makeCtx({ upload_type: 'file', title: '  My video  ' });
      await muxController.postDirectUpload(ctx);

      expect(mocks.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ title: 'My video', upload_id: 'up-1' }),
      });
      expect(ctx.send).toHaveBeenCalled();
    });

    it('refuses a title that is not a text or longer than 255 characters before Mux is called', async () => {
      for (const title of [42, 'x'.repeat(256)]) {
        await expect(muxController.postDirectUpload(makeCtx({ upload_type: 'file', title }))).rejects.toThrow(
          'Invalid request body'
        );
      }
      expect(mocks.getDirectUploadUrl).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
    });
  });

  describe('postRemoteUpload', () => {
    it('falls back to the placeholder for a missing, blank or too short title', async () => {
      for (const extra of [{}, { title: '' }, { title: 'ab' }]) {
        mocks.create.mockClear();
        await muxController.postRemoteUpload(
          makeCtx({ upload_type: 'url', url: 'https://videos.test/a.mp4', ...extra })
        );
        expect(storedTitle()).toBe('Untitled upload');
      }
    });

    it('keeps a usable title', async () => {
      await muxController.postRemoteUpload(
        makeCtx({ upload_type: 'url', url: 'https://videos.test/a.mp4', title: 'Remote video' })
      );

      expect(mocks.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ title: 'Remote video', asset_id: 'as-1' }),
      });
    });
  });
});

describe('upload handlers never leak an unexpected error (v3.5.1)', () => {
  const GENERIC = {
    data: null,
    error: { status: 500, name: 'InternalServerError', message: 'Internal Server Error' },
  };

  beforeEach(() => {
    mocks.getConfig.mockReset().mockResolvedValue({ uploadCorsOrigins: 'https://app.test' });
    mocks.getDirectUploadUrl.mockReset().mockResolvedValue({ id: 'up-1', url: 'https://storage.test/up-1' });
    mocks.createRemoteAsset.mockReset().mockResolvedValue({ id: 'as-1' });
    mocks.storeTextTracks.mockReset().mockResolvedValue([]);
    mocks.create.mockReset().mockResolvedValue({ id: 1 });
    (globalThis as any).strapi = {
      documents: () => ({ create: mocks.create }),
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    };
  });

  // Same body as the vivido2-api upload error mapping (#56)
  const MUX_FAILED = {
    data: null,
    error: {
      status: 502,
      name: 'BadGatewayError',
      message: 'Video upload service unavailable',
      details: { code: 'mux_upload_failed' },
    },
  };

  const muxFailure = () => Object.assign(new Error('Mux raw answer: invalid token abc123'), { status: 401 });

  it('postDirectUpload answers 502 mux_upload_failed when Mux fails, never the Mux status or text', async () => {
    mocks.getDirectUploadUrl.mockRejectedValue(muxFailure());
    const ctx = makeCtx({ upload_type: 'file', title: 'My video' });

    await expect(muxController.postDirectUpload(ctx)).resolves.toBeUndefined();

    expect(ctx.status).toBe(502);
    expect(ctx.body).toEqual(MUX_FAILED);
    expect(ctx.send).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    const log = (globalThis as any).strapi.log;
    const logged = JSON.stringify([...log.warn.mock.calls, ...log.error.mock.calls]);
    expect(logged).toContain('upstream status 401');
    expect(logged).not.toContain('abc123');
  });

  it('a Mux error that looks like a client error (expose: true) still answers 502', async () => {
    mocks.getDirectUploadUrl.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401, expose: true }));
    const ctx = makeCtx({ upload_type: 'file', title: 'My video' });

    await muxController.postDirectUpload(ctx);

    expect(ctx.status).toBe(502);
    expect(ctx.body).toEqual(MUX_FAILED);
  });

  it('postRemoteUpload answers a fixed 500 when storing the asset fails', async () => {
    mocks.create.mockRejectedValue(new Error('relation "muxassets" does not exist'));
    const ctx = makeCtx({ upload_type: 'url', url: 'https://videos.test/a.mp4', title: 'Remote video' });

    await muxController.postRemoteUpload(ctx);

    expect(ctx.status).toBe(500);
    expect(ctx.body).toEqual(GENERIC);
  });

  it('postDirectUpload answers a fixed 500 when storing the asset fails', async () => {
    mocks.create.mockRejectedValue(new Error('duplicate key value violates unique constraint "x"'));
    const ctx = makeCtx({ upload_type: 'file', title: 'My video' });

    await muxController.postDirectUpload(ctx);

    expect(ctx.status).toBe(500);
    expect(ctx.body).toEqual(GENERIC);
  });

  it('postRemoteUpload answers 502 mux_upload_failed when Mux fails', async () => {
    mocks.createRemoteAsset.mockRejectedValue(muxFailure());
    const ctx = makeCtx({ upload_type: 'url', url: 'https://videos.test/a.mp4', title: 'Remote video' });

    await expect(muxController.postRemoteUpload(ctx)).resolves.toBeUndefined();

    expect(ctx.status).toBe(502);
    expect(ctx.body).toEqual(MUX_FAILED);
    expect(ctx.send).not.toHaveBeenCalled();
  });

  it('validation errors still reach Strapi as a ValidationError (400)', async () => {
    for (const handler of [muxController.postDirectUpload, muxController.postRemoteUpload]) {
      await expect(handler(makeCtx({ upload_type: 'file', title: 42 }))).rejects.toMatchObject({
        name: 'ValidationError',
        message: 'Invalid request body',
      });
    }
  });
});
