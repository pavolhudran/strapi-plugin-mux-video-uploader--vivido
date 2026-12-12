import { accountOfAsset } from './accounts';
import { getService } from './index';
import { forEachRateLimit } from './rate-limit';
import { ASSET_MODEL } from './types';

export const ASSET_NO_LONGER_EXISTS = 'Asset does not exist on Mux';

const PAGE_SIZE = 100;

export interface SyncResult {
  scanned: number;
  processed: number;
  failed: number;
}

// Rows that miss data from Mux and are not already marked as gone
export const SYNC_FILTER = {
  $and: [
    { $or: [{ error_message: { $null: true } }, { error_message: { $ne: ASSET_NO_LONGER_EXISTS } }] },
    {
      $or: [
        { asset_id: { $null: true } },
        { playback_id: { $null: true } },
        { duration: { $null: true } },
        { aspect_ratio: { $null: true } },
        { isReady: false },
      ],
    },
  ],
};

const isNotFound = (error: any): boolean => error?.type === 'not_found' || error?.status === 404;

// Refreshes one row from Mux. Throws on a Mux failure other than "not found", so the caller counts it
// as failed and the row stays as it is (the old code marked such rows as missing).
export const syncAsset = async (row: any): Promise<void> => {
  const mux = getService('mux');
  // The row's own account: asking another Mux environment would answer "not found" and mark it as gone
  const account = accountOfAsset(row);
  let asset: any;
  let gone = false;

  try {
    if (row.asset_id) {
      asset = await mux.getAssetById(row.asset_id, account);
    } else if (row.upload_id) {
      asset = await mux.getAssetByUploadId(row.upload_id, account);
    } else {
      strapi.log.warn(`[mux-video-uploader] sync: mux-asset ${row.id} has neither asset_id nor upload_id`);
      return;
    }
  } catch (error) {
    if (!isNotFound(error)) throw error;
    gone = true;
  }

  // An upload that Mux has not turned into an asset yet: nothing to copy, nothing to mark
  if (!asset && !gone) return;

  const data: Record<string, unknown> = {};

  if (asset) {
    const playbackIds: Array<{ id: string; policy: string }> = Array.isArray(asset.playback_ids)
      ? asset.playback_ids
      : [];
    const wantedPolicy = row.signed ? 'signed' : 'public';
    const playbackId = (playbackIds.find((entry) => entry.policy === wantedPolicy) ?? playbackIds[0])?.id;

    data.asset_id = asset.id;
    data.aspect_ratio = asset.aspect_ratio ?? null;
    data.duration = typeof asset.duration === 'number' ? asset.duration : null;
    data.isReady = asset.status === 'ready';
    if (playbackId) data.playback_id = playbackId;
  } else {
    data.error_message = ASSET_NO_LONGER_EXISTS;
    data.isReady = false;
  }

  await strapi.db.query(ASSET_MODEL).update({ where: { id: row.id }, data });
};

// Not called anywhere: bootstrap keeps `sync()` commented out (vivido2-api#55, agreed with Pavol).
// Keyset pagination (id > last seen) so rows that leave the filter while we work cannot shift pages.
const sync = async (options: { count?: number; interval?: number } = {}): Promise<SyncResult> => {
  const result: SyncResult = { scanned: 0, processed: 0, failed: 0 };
  let lastId = 0;

  for (;;) {
    const rows: any[] = await strapi.db.query(ASSET_MODEL).findMany({
      where: { $and: [SYNC_FILTER, { id: { $gt: lastId } }] },
      orderBy: { id: 'asc' },
      limit: PAGE_SIZE,
    });

    if (!rows || rows.length === 0) break;

    result.scanned += rows.length;
    lastId = rows[rows.length - 1].id;

    // Mux allows 5 read requests per second
    const batch = await forEachRateLimit(rows, syncAsset, {
      count: options.count ?? 5,
      interval: options.interval ?? 1000,
      onError: (error, row) => strapi.log.error(`[mux-video-uploader] sync failed for mux-asset ${row.id}`, error),
    });

    result.processed += batch.processed;
    result.failed += batch.failed;

    if (rows.length < PAGE_SIZE) break;
  }

  if (result.scanned > 0) {
    strapi.log.info(
      `[mux-video-uploader] sync: scanned ${result.scanned}, processed ${result.processed}, failed ${result.failed}`
    );
  }

  return result;
};

export { sync };
