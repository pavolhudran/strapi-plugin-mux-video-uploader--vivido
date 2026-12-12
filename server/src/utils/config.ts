import { PLUGIN_NAME } from '../constants';

/** Credentials of one Mux account (DEFAULT uses the top-level fields of Config) */
export interface MuxAccountConfig {
  accessTokenId: string;
  secretKey: string;
  playbackSigningId?: string;
  playbackSigningSecret?: string;
  /** One secret or a comma-separated list (rotation) */
  webhookSigningSecret?: string;
}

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
  /** Further Mux accounts by key (v3.6.0); DEFAULT is the top-level fields above */
  accounts?: Record<string, MuxAccountConfig>;
  /** Optional async lookup asked before `accounts` (v3.6.0); null/undefined → the static map */
  resolveAccount?: (key: string) => Promise<MuxAccountConfig | null | undefined>;
}

type GetConfigFunction = () => Promise<Config>;

const getConfig: GetConfigFunction = async () => await strapi.config.get(`plugin::${PLUGIN_NAME}`);

export { getConfig };
