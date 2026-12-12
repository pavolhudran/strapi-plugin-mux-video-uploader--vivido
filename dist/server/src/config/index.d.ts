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
        accounts: {};
        resolveAccount: any;
    };
    validator(config: Config): void;
};
export default _default;
