import Mux from '@mux/mux-node';
import { ParsedUploadConfig, StoredTextTrack } from '../../../types/shared-types';
export interface UploadRequestConfig {
    /**
     * Enable static renditions by setting this to 'standard'. Can be overwritten on a per-asset basis.
     * @see {@link https://docs.mux.com/guides/video/enable-static-mp4-renditions#why-enable-mp4-support}
     * @defaultValue 'none'
     */
    mp4_support?: 'none' | 'standard';
    /**
     * Max resolution tier can be used to control the maximum resolution_tier your asset is encoded, stored, and streamed at.
     * @see {@link https://docs.mux.com/guides/stream-videos-in-4k}
     * @defaultValue '1080p'
     */
    max_resolution_tier?: '2160p' | '1440p' | '1080p';
    signed?: 'true' | 'false';
}
/** Test helper: forget every cached client */
export declare const resetMuxClients: () => void;
/**
 * The Mux client of one account (v3.6.0). No key / null / "DEFAULT" → the legacy single-account config.
 * An unknown account throws AccountNotConfiguredError before any client is built.
 */
export declare const getMuxClient: (key?: string | null) => Promise<Mux>;
declare const muxService: () => {
    accountsScoped: true;
    signTextTrack(id: string | number): Promise<{
        expires: number;
        signature: string;
    }>;
    getAssetById(assetId: string, account?: string | null): Promise<Mux.Video.Assets.Asset>;
    getAssetByUploadId(uploadId: string, account?: string | null): Promise<Mux.Video.Assets.Asset>;
    getDirectUploadUrl({ config, storedTextTracks, corsOrigin, account, }: {
        config: ParsedUploadConfig;
        storedTextTracks: StoredTextTrack[];
        corsOrigin: string;
        /** Account key of the new asset (host: ctx.state.muxAccount); none → DEFAULT */
        account?: string | null;
    }): Promise<Mux.Video.Uploads.Upload>;
    createRemoteAsset({ url, config, storedTextTracks, account, }: {
        url: string;
        storedTextTracks: StoredTextTrack[];
        config: ParsedUploadConfig;
        /** Account key of the new asset (host: ctx.state.muxAccount); none → DEFAULT */
        account?: string | null;
    }): Promise<Mux.Video.Assets.Asset>;
    deleteAsset(assetId: string, account?: string | null): Promise<boolean>;
    signPlaybackId(playbackId: string, type: string, account?: string | null): Promise<{
        token: string & Partial<Record<import("@mux/mux-node/util/jwt-types").TypeTokenValues, string>>;
    }>;
    createAssetTextTracks(assetId: string, tracks: Mux.Video.Assets.AssetCreateTrackParams[], account?: string | null): Promise<Mux.Video.Assets.Track[]>;
    deleteAssetTextTracks(assetId: string, trackIds: string[], account?: string | null): Promise<void[]>;
};
export default muxService;
export type MuxService = ReturnType<typeof muxService>;
