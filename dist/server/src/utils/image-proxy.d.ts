import type { Context } from 'koa';
export interface ImageRequest {
    url: string;
    contentType: string;
}
type Query = Record<string, unknown>;
export declare const buildThumbnailRequest: (param: unknown, query: Query) => ImageRequest | null;
export declare const buildAnimatedRequest: (param: unknown, query: Query) => ImageRequest | null;
export declare const buildStoryboardRequest: (param: unknown, query: Query) => ImageRequest | null;
type StreamGetter = (url: string, options: Record<string, unknown>) => Promise<{
    data: unknown;
}>;
export declare const proxyMuxImage: (ctx: Context, request: ImageRequest | null, get?: StreamGetter) => Promise<void>;
export {};
