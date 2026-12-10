export interface Config {
    accessTokenId?: string;
    secretKey?: string;
    webhookSigningSecret?: string;
    webhookSignatureMode?: 'enforce' | 'warn';
    playbackSigningId?: string;
    playbackSigningSecret?: string;
    uploadCorsOrigins?: string | string[];
    publicReadsRequireVerified?: boolean;
    textTrackSigningSecret?: string;
}
type GetConfigFunction = () => Promise<Config>;
declare const getConfig: GetConfigFunction;
export { getConfig };
