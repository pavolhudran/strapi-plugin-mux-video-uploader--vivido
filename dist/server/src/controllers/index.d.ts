/// <reference types="koa" />
declare const _default: {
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
export default _default;
