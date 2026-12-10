import { MuxService } from '../services/mux';
export type ServiceName = 'mux';
export type ServiceType<T> = T extends 'mux' ? MuxService : never;
export declare const ASSET_MODEL: "plugin::mux-video-uploader.mux-asset";
export declare const TEXT_TRACK_MODEL: "plugin::mux-video-uploader.mux-text-track";
/** `passthrough` of a Mux text track that came from a temporary mux-text-track row: `mtt:<row id>` */
export declare const TEXT_TRACK_PASSTHROUGH_PREFIX = "mtt:";
