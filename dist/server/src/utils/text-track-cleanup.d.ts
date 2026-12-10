export declare const STALE_TEXT_TRACK_AGE_MS: number;
export declare const storedTextTrackIdFromPassthrough: (passthrough: unknown) => number | undefined;
/** Mux reported the track ready or errored: it will not fetch the file again. */
export declare const deleteConfirmedTextTrack: (data: {
    passthrough?: unknown;
} | undefined) => Promise<boolean>;
/** Rows whose signed URL expired long ago: uploads that never finished, rows from before 3.5.0. */
export declare const purgeStaleTextTracks: (nowMs?: number) => Promise<number>;
