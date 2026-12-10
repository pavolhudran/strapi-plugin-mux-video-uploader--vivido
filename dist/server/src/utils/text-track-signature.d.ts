/// <reference types="node" />
/// <reference types="node" />
/**
 * Mux fetches a subtitle only after the upload has finished. A direct upload URL is valid
 * for one hour, so the signature has to live longer than that.
 */
export declare const TEXT_TRACK_URL_TTL_SECONDS: number;
export interface TextTrackSecretSource {
    textTrackSigningSecret?: string;
    secretKey?: string;
}
/** The signing key: derived, so the configured secret itself never signs anything. */
export declare const resolveTextTrackKey: (config: TextTrackSecretSource | undefined) => Buffer;
export declare const signTextTrack: (key: Buffer, id: string | number, nowMs?: number) => {
    expires: number;
    signature: string;
};
export declare const isValidTextTrackSignature: (key: Buffer, id: string | number, expires: unknown, signature: unknown, nowMs?: number) => boolean;
