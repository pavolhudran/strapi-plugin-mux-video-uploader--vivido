export declare const CREATE_FIELDS: readonly ["title", "upload_id"];
export declare const pickCreateData: (body: unknown) => Record<string, unknown>;
export declare const UNTITLED_ASSET_TITLE = "Untitled upload";
export declare const isValidAssetTitle: (title: unknown) => boolean;
export declare const resolveAssetTitle: (title: unknown) => string;
export declare const isValidUploadId: (value: unknown) => value is string;
export declare const isUploader: (row: unknown, userId: number) => boolean;
