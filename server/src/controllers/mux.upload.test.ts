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
vi.mock('../utils/resolve-mux-asset', () => ({ queryAsset: vi.fn(), resolveMuxAsset: vi.fn() }));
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
