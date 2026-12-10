import { PLUGIN_NAME } from '../constants';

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

const getConfig: GetConfigFunction = async () => await strapi.config.get(`plugin::${PLUGIN_NAME}`);

export { getConfig };
