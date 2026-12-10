import type { Context } from 'koa';
export type Caller = {
    kind: 'admin';
} | {
    kind: 'user';
    userId: number;
} | {
    kind: 'anonymous';
};
type Attributes = Record<string, unknown>;
export declare const CONTENT_RELATIONS: readonly ["lesson", "course", "playlist"];
export declare const OWNER_RELATIONS: readonly ["lesson", "course", "playlist", "profile"];
export declare const PUBLIC_ASSET_FIELDS: readonly ["id", "documentId", "title", "playback_id", "signed", "isReady", "duration", "aspect_ratio", "chapters"];
export declare const resolveCaller: (ctx: Context) => Caller;
export declare const hostAttributes: () => Attributes;
export declare const ownerUserIdOf: (asset: any) => number | null;
export declare const ownershipFilter: (userId: number, attributes: Attributes) => Record<string, unknown> | null;
export declare const ownerPopulate: (attributes: Attributes) => Record<string, unknown>;
export declare const contextPopulate: (attributes: Attributes) => Record<string, unknown>;
export declare const isPubliclyVisible: (entity: any, kind: 'content' | 'profile', requireVerified: boolean) => boolean;
export declare const toPublicAsset: (asset: any, context: Record<string, unknown>) => Record<string, unknown>;
export declare const toOwnerAsset: (asset: any) => Record<string, unknown>;
export declare const toOwnerRow: (asset: any) => Record<string, unknown>;
export declare const resolvePublicContext: (assetDocumentId: string, attributes: Attributes, requireVerified: boolean) => Promise<Record<string, unknown>>;
export {};
