export declare const DEFAULT_TOLERANCE_SECONDS = 300;
export type WebhookSignatureFailure = 'missing_secret' | 'missing_header' | 'malformed_header' | 'missing_raw_body' | 'timestamp_out_of_tolerance' | 'signature_mismatch';
export type WebhookSignatureResult = {
    valid: true;
    matchedIndex: number;
} | {
    valid: false;
    reason: WebhookSignatureFailure;
};
export interface VerifyMuxWebhookSignatureInput {
    rawBody: string | null | undefined;
    header: unknown;
    secrets: string[];
    nowSeconds?: number;
    toleranceSeconds?: number;
}
export declare const parseSigningSecrets: (value: unknown) => string[];
export declare const toRawBodyString: (raw: unknown) => string | null;
export declare const parseSignatureHeader: (header: unknown) => {
    timestamp: number;
    signatures: string[];
} | null;
export declare const computeSignature: (secret: string, timestamp: number, rawBody: string) => string;
export declare const verifyMuxWebhookSignature: ({ rawBody, header, secrets, nowSeconds, toleranceSeconds, }: VerifyMuxWebhookSignatureInput) => WebhookSignatureResult;
