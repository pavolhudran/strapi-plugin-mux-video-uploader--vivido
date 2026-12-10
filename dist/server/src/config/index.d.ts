import { Config } from '../utils/config';
declare const _default: {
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
    };
    validator(config: Config): void;
};
export default _default;
