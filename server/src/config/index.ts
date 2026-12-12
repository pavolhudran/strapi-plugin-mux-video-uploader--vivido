import { Config } from '../utils/config';
import { validateAccountsConfig } from '../utils/accounts';

export default {
  default: {
    accessTokenId: '',
    secretKey: '',
    webhookSigningSecret: '',
    webhookSignatureMode: 'enforce',
    playbackSigningId: '',
    playbackSigningSecret: '',
    uploadCorsOrigins: '',
    publicReadsRequireVerified: true,
    textTrackSigningSecret: '',
    // Several Mux accounts (v3.6.0): further accounts by key; DEFAULT is the fields above
    accounts: {},
    // Optional async (key) => credentials | null, asked before `accounts` (e.g. creator-owned accounts)
    resolveAccount: undefined,
  },
  validator(config: Config) {
    const missingConfigs = [];

    if (!config.accessTokenId) {
      missingConfigs.push('accessTokenId');
    }

    if (!config.secretKey) {
      missingConfigs.push('secretKey');
    }

    if (missingConfigs.length > 0) {
      throw new Error(
        `Please remember to set up the file based config for your plugin.  Refer to the "Configuration" of the README for this plugin for additional details.  Configs missing: ${missingConfigs.join(', ')}`
      );
    }

    // Every further account needs token id + secret; keys must be valid (messages name fields, never values)
    validateAccountsConfig(config);
  },
};
