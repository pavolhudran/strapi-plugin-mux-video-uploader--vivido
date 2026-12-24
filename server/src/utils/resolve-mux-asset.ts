import { MuxAsset } from '../content-types/mux-asset/types';
import { accountFilter } from './accounts';
import { ASSET_MODEL } from './types';

/** No asset row matches (a webhook for an asset this app does not know is skipped, not retried). */
export class MuxAssetNotFoundError extends Error {
  constructor() {
    super('Unable to resolve mux-asset');
    this.name = 'MuxAssetNotFoundError';
  }
}

export const isMuxAssetNotFound = (error: unknown): boolean => error instanceof MuxAssetNotFoundError;

/**
 * The first asset row matching `filters`. With `account` (v3.6.0, webhooks) only rows of that account
 * are considered: DEFAULT also matches rows without a key; on a host without the `mux_account`
 * attribute another account matches nothing. A row of another account is never returned.
 */
export const resolveMuxAsset = async (filters: MuxAssetFilter, account?: string): Promise<MuxAsset> => {
  // const muxAssets = await strapi.documents(ASSET_MODEL).findMany({
  //   filters: filters as any
  // });

  let scoped: Record<string, unknown> = filters as Record<string, unknown>;
  if (account !== undefined) {
    const scope = accountFilter(account);
    if (scope === null) throw new MuxAssetNotFoundError();
    if (Object.keys(scope).length > 0) scoped = { $and: [filters, scope] };
  }

  const muxAssets = await strapi.db.query(ASSET_MODEL).findMany({
    filters: scoped,
  });

  const asset = muxAssets ? (Array.isArray(muxAssets) ? muxAssets[0] : muxAssets) : undefined;

  if (!asset) throw new MuxAssetNotFoundError();

  return asset;
};

export interface MuxAssetFilter {
  upload_id?: string;
  asset_id?: string;
  documentId?: string;
  id?: string;
}

/**
 * @param model - The model to query (defaults to ASSET_MODEL)
 * Handles operations using Strapi v5 API first, then database fallback
 * @param id - The ID (can be numeric string or document ID string)
 * @param action - The action to perform: 'findOne', 'delete', or 'update'
 * @param opts - Additional options for the operation
 * @returns The result of the operation
 */
export const queryAsset = async (
  model: any = ASSET_MODEL,
  id: string | number,
  action: 'findOne' | 'delete' | 'update',
  opts = {}
): Promise<any> => {
  // Test if ID is numeric first to choose the right approach
  if (/^\d+$/.test(String(id))) {
    // Numeric ID - use database query directly
    return strapi.db.query(model)[action]({ where: { id: +id }, ...opts });
  }
  // Non-numeric ID - try v5 API first, then database fallback
  try {
    const docs = strapi.documents(model);
    return await {
      findOne: () => docs.findOne({ documentId: String(id), ...opts }),
      delete: () => docs.delete({ documentId: String(id) }),
      update: () => docs.update({ documentId: String(id), ...opts }),
    }[action]();
  } catch {
    return strapi.db.query(model)[action]({ where: { document_id: id }, ...opts });
  }
};
