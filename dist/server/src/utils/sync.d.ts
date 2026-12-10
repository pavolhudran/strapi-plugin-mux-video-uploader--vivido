export declare const ASSET_NO_LONGER_EXISTS = "Asset does not exist on Mux";
export interface SyncResult {
    scanned: number;
    processed: number;
    failed: number;
}
export declare const SYNC_FILTER: {
    $and: ({
        $or: ({
            error_message: {
                $null: boolean;
                $ne?: undefined;
            };
        } | {
            error_message: {
                $ne: string;
                $null?: undefined;
            };
        })[];
    } | {
        $or: ({
            asset_id: {
                $null: boolean;
            };
            playback_id?: undefined;
            duration?: undefined;
            aspect_ratio?: undefined;
            isReady?: undefined;
        } | {
            playback_id: {
                $null: boolean;
            };
            asset_id?: undefined;
            duration?: undefined;
            aspect_ratio?: undefined;
            isReady?: undefined;
        } | {
            duration: {
                $null: boolean;
            };
            asset_id?: undefined;
            playback_id?: undefined;
            aspect_ratio?: undefined;
            isReady?: undefined;
        } | {
            aspect_ratio: {
                $null: boolean;
            };
            asset_id?: undefined;
            playback_id?: undefined;
            duration?: undefined;
            isReady?: undefined;
        } | {
            isReady: boolean;
            asset_id?: undefined;
            playback_id?: undefined;
            duration?: undefined;
            aspect_ratio?: undefined;
        })[];
    })[];
};
export declare const syncAsset: (row: any) => Promise<void>;
declare const sync: (options?: {
    count?: number;
    interval?: number;
}) => Promise<SyncResult>;
export { sync };
