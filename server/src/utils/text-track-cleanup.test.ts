import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  STALE_TEXT_TRACK_AGE_MS,
  deleteConfirmedTextTrack,
  purgeStaleTextTracks,
  storedTextTrackIdFromPassthrough,
} from './text-track-cleanup';

const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

describe('text track cleanup (D09-5)', () => {
  let deleteMany: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.fn>;
  let queriedUid: string | undefined;

  beforeEach(() => {
    deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    warn = vi.fn();
    queriedUid = undefined;
    vi.stubGlobal('strapi', {
      db: {
        query: (uid: string) => {
          queriedUid = uid;
          return { deleteMany };
        },
      },
      log: { warn, info: vi.fn() },
    });
  });

  describe('storedTextTrackIdFromPassthrough', () => {
    it('reads the row id', () => {
      expect(storedTextTrackIdFromPassthrough('mtt:42')).toBe(42);
    });

    it.each([undefined, null, '', 'mtt:', 'mtt:abc', 'mtt:1 or 1=1', 'x:42', '42', 42, { id: 42 }])(
      'ignores %j',
      (value) => {
        expect(storedTextTrackIdFromPassthrough(value)).toBeUndefined();
      }
    );
  });

  describe('deleteConfirmedTextTrack', () => {
    it('deletes the temporary row named by the passthrough', async () => {
      await expect(deleteConfirmedTextTrack({ passthrough: 'mtt:42' })).resolves.toBe(true);
      expect(queriedUid).toBe('plugin::mux-video-uploader.mux-text-track');
      expect(deleteMany).toHaveBeenCalledWith({
        where: { id: 42, track_id: { $null: true }, asset_id: { $null: true } },
      });
    });

    it('does nothing for a track without our passthrough (generated captions)', async () => {
      await expect(deleteConfirmedTextTrack({ passthrough: undefined })).resolves.toBe(false);
      await expect(deleteConfirmedTextTrack(undefined)).resolves.toBe(false);
      expect(deleteMany).not.toHaveBeenCalled();
    });

    it('reports false when the row is already gone (second webhook delivery)', async () => {
      deleteMany.mockResolvedValue({ count: 0 });
      await expect(deleteConfirmedTextTrack({ passthrough: 'mtt:42' })).resolves.toBe(false);
    });

    it('never throws: a database error is logged without the file contents', async () => {
      deleteMany.mockRejectedValue(new Error('connection lost'));
      await expect(deleteConfirmedTextTrack({ passthrough: 'mtt:42' })).resolves.toBe(false);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('42');
    });
  });

  describe('purgeStaleTextTracks', () => {
    it('deletes only temporary rows older than 24 hours', async () => {
      deleteMany.mockResolvedValue({ count: 7 });
      await expect(purgeStaleTextTracks(NOW)).resolves.toBe(7);
      expect(STALE_TEXT_TRACK_AGE_MS).toBe(24 * 60 * 60 * 1000);
      expect(deleteMany).toHaveBeenCalledWith({
        where: {
          track_id: { $null: true },
          asset_id: { $null: true },
          createdAt: { $lt: new Date(NOW - STALE_TEXT_TRACK_AGE_MS) },
        },
      });
    });

    it('is safe to repeat: a second run deletes nothing', async () => {
      deleteMany.mockResolvedValueOnce({ count: 7 }).mockResolvedValueOnce({ count: 0 });
      await purgeStaleTextTracks(NOW);
      await expect(purgeStaleTextTracks(NOW)).resolves.toBe(0);
    });
  });
});
