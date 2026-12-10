import { Context } from 'koa';
declare const _default: {
    find: ((ctx: Context) => Promise<unknown>) & {
        readScoped: boolean;
    };
    findOne: (ctx: Context) => Promise<unknown>;
    count: (ctx: Context) => Promise<unknown>;
    create: (ctx: Context) => Promise<unknown>;
    update: (ctx: Context) => Promise<unknown>;
    del: (ctx: Context) => Promise<unknown>;
    getByUploadId: (ctx: Context) => Promise<unknown>;
    getByAssetId: (ctx: Context) => Promise<unknown>;
    getByPlaybackId: (ctx: Context) => Promise<unknown>;
};
export default _default;
