import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveMuxAsset } from './resolve-mux-asset';

describe('resolveMuxAsset — account scope (v3.6.0)', () => {
  let findMany: ReturnType<typeof vi.fn>;
  let attributes: Record<string, unknown>;

  beforeEach(() => {
    findMany = vi.fn().mockResolvedValue([{ id: 7 }]);
    attributes = { mux_account: { type: 'string' } };
    vi.stubGlobal('strapi', { db: { query: () => ({ findMany }) }, contentType: () => ({ attributes }) });
  });

  it('without an account: the filters as given (v3.5.1)', async () => {
    await resolveMuxAsset({ asset_id: 'as-1' });
    expect(findMany).toHaveBeenCalledWith({ filters: { asset_id: 'as-1' } });
  });

  it('resolveMuxAsset filters mux_account = account (DEFAULT also matches null rows)', async () => {
    await resolveMuxAsset({ asset_id: 'as-1' }, 'ERGOBODY');
    expect(findMany).toHaveBeenLastCalledWith({
      filters: { $and: [{ asset_id: 'as-1' }, { mux_account: { $eq: 'ERGOBODY' } }] },
    });

    await resolveMuxAsset({ upload_id: 'up-1' }, 'DEFAULT');
    expect(findMany).toHaveBeenLastCalledWith({
      filters: {
        $and: [{ upload_id: 'up-1' }, { $or: [{ mux_account: { $null: true } }, { mux_account: { $eq: 'DEFAULT' } }] }],
      },
    });
  });

  it('a row of another account is never found (the database applies the filter → no row)', async () => {
    findMany.mockResolvedValue([]);
    await expect(resolveMuxAsset({ asset_id: 'as-of-default' }, 'ERGOBODY')).rejects.toThrow(
      'Unable to resolve mux-asset'
    );
  });

  it('host without the attribute: DEFAULT matches as before, another account matches nothing without a query', async () => {
    attributes = {};
    await resolveMuxAsset({ asset_id: 'as-1' }, 'DEFAULT');
    expect(findMany).toHaveBeenLastCalledWith({ filters: { asset_id: 'as-1' } });

    findMany.mockClear();
    await expect(resolveMuxAsset({ asset_id: 'as-1' }, 'ERGOBODY')).rejects.toThrow('Unable to resolve mux-asset');
    expect(findMany).not.toHaveBeenCalled();
  });
});
