import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getAssetById: vi.fn(), getAssetByUploadId: vi.fn() }));
vi.mock('./index', () => ({
  getService: () => ({ getAssetById: mocks.getAssetById, getAssetByUploadId: mocks.getAssetByUploadId }),
}));

import { ASSET_NO_LONGER_EXISTS, SYNC_FILTER, sync, syncAsset } from './sync';

const READY = {
  id: 'mux-asset-1',
  status: 'ready',
  duration: 12.5,
  aspect_ratio: '16:9',
  playback_ids: [
    { id: 'signed-id', policy: 'signed' },
    { id: 'public-id', policy: 'public' },
  ],
};

describe('sync (#55)', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let log: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    vi.clearAllMocks();
    findMany = vi.fn().mockResolvedValue([]);
    update = vi.fn().mockResolvedValue({});
    log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    vi.stubGlobal('strapi', { db: { query: () => ({ findMany, update }) }, log });
  });

  it('filters on isReady (the real attribute) and skips rows already marked as gone', () => {
    const text = JSON.stringify(SYNC_FILTER);
    expect(text).toContain('"isReady":false');
    expect(text).not.toContain('is_ready');
    expect(SYNC_FILTER.$and[0]).toEqual({
      $or: [{ error_message: { $null: true } }, { error_message: { $ne: ASSET_NO_LONGER_EXISTS } }],
    });
  });

  it('copies the Mux state onto the row, picking the playback id that matches the policy', async () => {
    mocks.getAssetById.mockResolvedValue(READY);

    await syncAsset({ id: 1, asset_id: 'mux-asset-1', signed: true });

    expect(update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { asset_id: 'mux-asset-1', aspect_ratio: '16:9', duration: 12.5, isReady: true, playback_id: 'signed-id' },
    });
  });

  it('marks a row as gone only when Mux says not_found', async () => {
    mocks.getAssetById.mockRejectedValue({ type: 'not_found' });

    await syncAsset({ id: 2, asset_id: 'gone' });

    expect(update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { error_message: ASSET_NO_LONGER_EXISTS, isReady: false },
    });
  });

  it('leaves the row untouched on any other Mux error', async () => {
    mocks.getAssetById.mockRejectedValue(new Error('rate limited'));

    await expect(syncAsset({ id: 3, asset_id: 'x' })).rejects.toThrow('rate limited');
    expect(update).not.toHaveBeenCalled();
  });

  it('skips an upload that has no asset yet, and a row without any Mux id', async () => {
    mocks.getAssetByUploadId.mockResolvedValue(undefined);

    await syncAsset({ id: 4, upload_id: 'upload-1' });
    await syncAsset({ id: 5 });

    expect(update).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('pages by id until a short page, awaits every row and counts failures', async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, asset_id: `a${index + 1}` }));
    const secondPage = [{ id: 101, asset_id: 'a101' }];
    findMany.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage);
    mocks.getAssetById.mockImplementation(async (assetId: string) => {
      if (assetId === 'a7') throw new Error('boom');
      return READY;
    });

    const result = await sync({ interval: 0 });

    expect(result).toEqual({ scanned: 101, processed: 100, failed: 1 });
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[0][0]).toMatchObject({ orderBy: { id: 'asc' }, limit: 100 });
    expect(findMany.mock.calls[1][0].where.$and[1]).toEqual({ id: { $gt: 100 } });
    expect(update).toHaveBeenCalledTimes(100);
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it('asks the account of the row (v3.6.0), DEFAULT for a row without one', async () => {
    mocks.getAssetById.mockResolvedValue(READY);
    mocks.getAssetByUploadId.mockResolvedValue(undefined);

    await syncAsset({ id: 1, asset_id: 'mux-asset-1', mux_account: 'ERGOBODY' });
    expect(mocks.getAssetById).toHaveBeenLastCalledWith('mux-asset-1', 'ERGOBODY');

    await syncAsset({ id: 2, upload_id: 'up-2', mux_account: 'ERGOBODY' });
    expect(mocks.getAssetByUploadId).toHaveBeenLastCalledWith('up-2', 'ERGOBODY');

    await syncAsset({ id: 3, asset_id: 'mux-asset-3' });
    expect(mocks.getAssetById).toHaveBeenLastCalledWith('mux-asset-3', 'DEFAULT');
  });

  it('does nothing when no row needs syncing', async () => {
    await expect(sync({ interval: 0 })).resolves.toEqual({ scanned: 0, processed: 0, failed: 0 });
    expect(update).not.toHaveBeenCalled();
  });
});
