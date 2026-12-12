/// <reference types="koa" />
declare const _default: {
    register: ({ strapi }: {
        strapi: import("@strapi/types/dist/core").Strapi;
    }) => void;
    bootstrap: ({ strapi }: {
        strapi: import("@strapi/types/dist/core").Strapi;
    }) => Promise<void>;
    destroy: ({ strapi }: {
        strapi: import("@strapi/types/dist/core").Strapi;
    }) => void;
    config: {
        default: {
            accessTokenId: string;
            secretKey: string;
            webhookSigningSecret: string;
            webhookSignatureMode: string;
            playbackSigningId: string;
            playbackSigningSecret: string;
            uploadCorsOrigins: string;
            publicReadsRequireVerified: boolean;
            textTrackSigningSecret: string;
            accounts: {};
            resolveAccount: any;
        };
        validator(config: import("./utils/config").Config): void;
    };
    controllers: {
        'mux-asset': {
            find: ((ctx: import("koa").Context) => Promise<unknown>) & {
                readScoped: boolean;
            };
            findOne: (ctx: import("koa").Context) => Promise<unknown>;
            count: (ctx: import("koa").Context) => Promise<unknown>;
            create: (ctx: import("koa").Context) => Promise<unknown>;
            update: (ctx: import("koa").Context) => Promise<unknown>;
            del: (ctx: import("koa").Context) => Promise<unknown>;
            getByUploadId: (ctx: import("koa").Context) => Promise<unknown>;
            getByAssetId: (ctx: import("koa").Context) => Promise<unknown>;
            getByPlaybackId: (ctx: import("koa").Context) => Promise<unknown>;
        };
        mux: {
            postDirectUpload: (ctx: import("koa").Context) => Promise<unknown>;
            postRemoteUpload: (ctx: import("koa").Context) => Promise<unknown>;
            deleteMuxAsset: (ctx: import("koa").Context) => Promise<void>;
            muxWebhookHandler: (ctx: import("koa").Context) => Promise<void>;
            thumbnail: (ctx: import("koa").Context) => Promise<void>;
            storyboard: (ctx: import("koa").Context) => Promise<void>;
            signMuxPlaybackId: (ctx: import("koa").Context) => Promise<void>;
            textTrack: (ctx: import("koa").Context) => Promise<void>;
            animated: (ctx: import("koa").Context) => Promise<void>;
        };
        'mux-settings': {
            isConfigured: (ctx: import("koa").Context) => Promise<void>;
        };
    };
    routes: {
        admin: {
            type: string;
            routes: ({
                method: string;
                path: string;
                handler: string;
                config: {
                    policies: any[];
                    prefix: boolean;
                    auth?: undefined;
                    description?: undefined;
                };
            } | {
                method: string;
                path: string;
                handler: string;
                config: {
                    auth: boolean;
                    prefix: boolean;
                    policies?: undefined;
                    description?: undefined;
                };
            } | {
                method: string;
                path: string;
                handler: string;
                config: {
                    auth: boolean;
                    prefix: boolean;
                    description: string;
                    policies?: undefined;
                };
            } | {
                method: string;
                path: string;
                handler: string;
                config: {
                    prefix: boolean;
                    policies?: undefined;
                    auth?: undefined;
                    description?: undefined;
                };
            } | {
                method: string;
                path: string;
                handler: string;
                config: {
                    policies: any[];
                    prefix: boolean;
                    auth: boolean;
                    description?: undefined;
                };
            } | {
                method: string;
                path: string;
                handler: string;
                config: {
                    policies: any[];
                    prefix: boolean;
                    description: string;
                    auth?: undefined;
                };
            })[];
        };
        'content-api': {
            type: string;
            routes: {
                method: string;
                path: string;
                handler: string;
                config: {
                    description: string;
                    policies: any[];
                    prefix: boolean;
                };
            }[];
        };
    };
    services: {
        mux: () => {
            accountsScoped: true;
            signTextTrack(id: string | number): Promise<{
                expires: number;
                signature: string;
            }>;
            getAssetById(assetId: string, account?: string): Promise<import("@mux/mux-node/resources/video/assets").Asset>;
            getAssetByUploadId(uploadId: string, account?: string): Promise<import("@mux/mux-node/resources/video/assets").Asset>;
            getDirectUploadUrl({ config, storedTextTracks, corsOrigin, account, }: {
                config: {
                    mp4_support?: "none" | "standard";
                    static_renditions?: {
                        resolution?: "highest" | "audio-only";
                    }[];
                    max_resolution_tier?: "2160p" | "1440p" | "1080p";
                    video_quality?: "basic" | "plus" | "premium";
                    signed?: boolean;
                    autogenerated_captions_languages?: {
                        code?: "en" | "es" | "it" | "pt" | "de" | "fr" | "pl" | "ru" | "nl" | "ca" | "tr" | "sv" | "uk" | "no" | "fi" | "sk" | "el" | "cs" | "hr" | "da" | "ro" | "bg";
                        isSourceLanguage?: boolean;
                    }[];
                    custom_text_tracks?: {
                        name?: string;
                        file?: {
                            type?: string;
                            contents?: string;
                            name?: string;
                            size?: number;
                        };
                        language_code?: string;
                        closed_captions?: boolean;
                        stored_track?: import("@mux/mux-node/resources/video/assets").Track;
                    }[];
                    upload_type?: "file" | "url";
                };
                storedTextTracks: import("../../types/shared-types").StoredTextTrack[];
                corsOrigin: string;
                account?: string;
            }): Promise<import("@mux/mux-node/resources/video/uploads").Upload>;
            createRemoteAsset({ url, config, storedTextTracks, account, }: {
                url: string;
                storedTextTracks: import("../../types/shared-types").StoredTextTrack[];
                config: {
                    mp4_support?: "none" | "standard";
                    static_renditions?: {
                        resolution?: "highest" | "audio-only";
                    }[];
                    max_resolution_tier?: "2160p" | "1440p" | "1080p";
                    video_quality?: "basic" | "plus" | "premium";
                    signed?: boolean;
                    autogenerated_captions_languages?: {
                        code?: "en" | "es" | "it" | "pt" | "de" | "fr" | "pl" | "ru" | "nl" | "ca" | "tr" | "sv" | "uk" | "no" | "fi" | "sk" | "el" | "cs" | "hr" | "da" | "ro" | "bg";
                        isSourceLanguage?: boolean;
                    }[];
                    custom_text_tracks?: {
                        name?: string;
                        file?: {
                            type?: string;
                            contents?: string;
                            name?: string;
                            size?: number;
                        };
                        language_code?: string;
                        closed_captions?: boolean;
                        stored_track?: import("@mux/mux-node/resources/video/assets").Track;
                    }[];
                    upload_type?: "file" | "url";
                };
                account?: string;
            }): Promise<import("@mux/mux-node/resources/video/assets").Asset>;
            deleteAsset(assetId: string, account?: string): Promise<boolean>;
            signPlaybackId(playbackId: string, type: string, account?: string): Promise<{
                token: string & Partial<Record<import("@mux/mux-node/util/jwt-types").TypeTokenValues, string>>;
            }>;
            createAssetTextTracks(assetId: string, tracks: import("@mux/mux-node/resources/video/assets").AssetCreateTrackParams[], account?: string): Promise<import("@mux/mux-node/resources/video/assets").Track[]>;
            deleteAssetTextTracks(assetId: string, trackIds: string[], account?: string): Promise<void[]>;
        };
    };
    contentTypes: {
        'mux-asset': {
            schema: {
                kind: string;
                collectionName: string;
                info: {
                    description: string;
                    displayName: string;
                    singularName: string;
                    pluralName: string;
                };
                pluginOptions: {
                    'content-manager': {
                        visible: boolean;
                    };
                    'content-type-builder': {
                        visible: boolean;
                    };
                };
                options: {
                    draftAndPublish: boolean;
                };
                attributes: {
                    title: {
                        type: string;
                        private: boolean;
                        required: boolean;
                        maxLength: number;
                        minLength: number;
                        configurable: boolean;
                    };
                    upload_id: {
                        type: string;
                        required: boolean;
                        maxLength: number;
                    };
                    asset_id: {
                        type: string;
                        required: boolean;
                        maxLength: number;
                    };
                    playback_id: {
                        type: string;
                        required: boolean;
                        maxLength: number;
                    };
                    signed: {
                        type: string;
                        default: boolean;
                        required: boolean;
                    };
                    error_message: {
                        type: string;
                        required: boolean;
                        maxLength: number;
                    };
                    isReady: {
                        type: string;
                        default: boolean;
                        required: boolean;
                    };
                    duration: {
                        type: string;
                        required: boolean;
                    };
                    aspect_ratio: {
                        type: string;
                        required: boolean;
                    };
                    asset_data: {
                        type: string;
                    };
                };
            };
        };
        /**
         * Plugin server methods
         */
        'mux-text-track': {
            schema: {
                kind: string;
                collectionName: string;
                info: {
                    description: string;
                    displayName: string;
                    singularName: string;
                    pluralName: string;
                };
                pluginOptions: {
                    'content-manager': {
                        visible: boolean;
                    };
                    'content-type-builder': {
                        visible: boolean;
                    };
                };
                options: {
                    draftAndPublish: boolean;
                };
                attributes: {
                    name: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                    language_code: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                    closed_captions: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                    file: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                    track_id: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                    asset_id: {
                        type: string;
                        private: boolean;
                        required: boolean;
                    };
                };
            };
        };
    };
    policies: {};
    middlewares: {};
};
export default _default;
