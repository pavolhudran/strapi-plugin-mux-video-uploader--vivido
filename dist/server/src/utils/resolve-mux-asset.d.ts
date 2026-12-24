import { MuxAsset } from '../content-types/mux-asset/types';
/** No asset row matches (a webhook for an asset this app does not know is skipped, not retried). */
export declare class MuxAssetNotFoundError extends Error {
    constructor();
}
export declare const isMuxAssetNotFound: (error: unknown) => boolean;
/**
 * The first asset row matching `filters`. With `account` (v3.6.0, webhooks) only rows of that account
 * are considered: DEFAULT also matches rows without a key; on a host without the `mux_account`
 * attribute another account matches nothing. A row of another account is never returned.
 */
export declare const resolveMuxAsset: (filters: MuxAssetFilter, account?: string) => Promise<MuxAsset>;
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
export declare const queryAsset: (model: any, id: string | number, action: 'findOne' | 'delete' | 'update', opts?: {}) => Promise<any>;
