import Mux from '@mux/mux-node';
import { errors } from '@strapi/utils';

import { ParsedUploadConfig, StoredTextTrack, uploadConfigToNewAssetInput } from '../../../types/shared-types';
import pluginPkg from '../../../package.json';
import { Config } from '../utils';
import { getAccount } from '../utils/accounts';
import { resolveTextTrackKey, signTextTrack } from '../utils/text-track-signature';
import { muxSignatureType } from '../utils/sign-type';

export interface UploadRequestConfig {
  /**
   * Enable static renditions by setting this to 'standard'. Can be overwritten on a per-asset basis.
   * @see {@link https://docs.mux.com/guides/video/enable-static-mp4-renditions#why-enable-mp4-support}
   * @defaultValue 'none'
   */
  mp4_support?: 'none' | 'standard';

  /**
   * Max resolution tier can be used to control the maximum resolution_tier your asset is encoded, stored, and streamed at.
   * @see {@link https://docs.mux.com/guides/stream-videos-in-4k}
   * @defaultValue '1080p'
   */
  max_resolution_tier?: '2160p' | '1440p' | '1080p';

  signed?: 'true' | 'false';
}

interface CachedClient {
  tokenId: string;
  tokenSecret: string;
  client: Mux;
}

// One client per account key; rebuilt when the account's credentials change (rotation, resolver)
const clients = new Map<string, CachedClient>();

/** Test helper: forget every cached client */
export const resetMuxClients = () => clients.clear();

/**
 * The Mux client of one account (v3.6.0). No key / null / "DEFAULT" → the legacy single-account config.
 * An unknown account throws AccountNotConfiguredError before any client is built.
 */
export const getMuxClient = async (key?: string | null): Promise<Mux> => {
  const account = await getAccount(key, await Config.getConfig());

  const cached = clients.get(account.key);
  if (cached && cached.tokenId === account.accessTokenId && cached.tokenSecret === account.secretKey) {
    return cached.client;
  }

  const client = new Mux({
    tokenId: account.accessTokenId,
    tokenSecret: account.secretKey,
    defaultHeaders: {
      'x-source-platform': `Strapi CMS | ${pluginPkg.version}`,
    },
  });
  clients.set(account.key, { tokenId: account.accessTokenId, tokenSecret: account.secretKey, client });

  return client;
};

// accountsScoped (v3.6.0): every Mux call takes an account key. Read by the host app, which refuses
// non-DEFAULT accounts when an older plugin without this marker is installed.
const muxService = () => ({
  accountsScoped: true as const,

  async signTextTrack(id: string | number) {
    return signTextTrack(resolveTextTrackKey(await Config.getConfig()), id);
  },

  async getAssetById(assetId: string, account?: string | null) {
    const { video } = await getMuxClient(account);

    return await video.assets.retrieve(assetId);
  },

  async getAssetByUploadId(uploadId: string, account?: string | null) {
    const { video } = await getMuxClient(account);

    const assets = await video.assets.list({ upload_id: uploadId });

    return assets.data[0];
  },

  async getDirectUploadUrl({
    config,
    storedTextTracks = [],
    corsOrigin,
    account,
  }: {
    config: ParsedUploadConfig;
    storedTextTracks: StoredTextTrack[];
    corsOrigin: string;
    /** Account key of the new asset (host: ctx.state.muxAccount); none → DEFAULT */
    account?: string | null;
  }): Promise<Mux.Video.Uploads.Upload> {
    if (!corsOrigin || corsOrigin === '*') {
      throw new Error('getDirectUploadUrl: corsOrigin must be an explicit origin');
    }

    const { video } = await getMuxClient(account);

    // video_quality is passed natively now (upstream #99); the encoding_tier workaround is gone.
    // AssetOptions is the type of new_asset_settings; inputs replaces the deprecated input param.
    const newAssetSettings: Mux.Video.Assets.AssetOptions = {
      inputs: uploadConfigToNewAssetInput(config, storedTextTracks) || [],
      playback_policy: [config.signed ? 'signed' : 'public'],
      video_quality: config.video_quality,
      max_resolution_tier: config.max_resolution_tier,
    };

    // Handle static renditions vs mp4_support (no conflicts)
    const staticRenditions = (config as any).static_renditions;
    if (staticRenditions && Array.isArray(staticRenditions) && staticRenditions.length > 0) {
      (newAssetSettings as any).static_renditions = staticRenditions;
    } else {
      // Always include mp4_support for API compatibility
      newAssetSettings.mp4_support = config.mp4_support;
    }

    return video.uploads.create({
      cors_origin: corsOrigin,
      new_asset_settings: newAssetSettings,
    });
  },

  async createRemoteAsset({
    url,
    config,
    storedTextTracks,
    account,
  }: {
    url: string;
    storedTextTracks: StoredTextTrack[];
    config: ParsedUploadConfig;
    /** Account key of the new asset (host: ctx.state.muxAccount); none → DEFAULT */
    account?: string | null;
  }) {
    const { video } = await getMuxClient(account);

    // inputs replaces the deprecated input param on asset creation (upstream #99)
    const assetParams: Mux.Video.Assets.AssetCreateParams = {
      inputs: uploadConfigToNewAssetInput(config, storedTextTracks, url) || [],
      playback_policy: [config.signed ? 'signed' : 'public'],
      video_quality: config.video_quality,
      max_resolution_tier: config.max_resolution_tier,
    };

    // Handle static renditions vs mp4_support (no conflicts)
    const staticRenditions = (config as any).static_renditions;
    if (staticRenditions && Array.isArray(staticRenditions) && staticRenditions.length > 0) {
      (assetParams as any).static_renditions = staticRenditions;
    } else {
      // Always include mp4_support for API compatibility
      assetParams.mp4_support = config.mp4_support;
    }

    return video.assets.create(assetParams);
  },

  async deleteAsset(assetId: string, account?: string | null) {
    const { video } = await getMuxClient(account);

    await video.assets.delete(assetId);

    return true;
  },

  // Signs with the signing key of the asset's account: a token of one Mux environment is not valid in another
  async signPlaybackId(playbackId: string, type: string, account?: string | null) {
    // vivido2-api T-082: `animated` is signed as `gif` (the SDK knows no "animated"); an unknown type is refused
    // before any SDK call instead of a thrown 500
    const signatureType = muxSignatureType(type);
    if (!signatureType) {
      throw new errors.ValidationError('Invalid or missing type');
    }
    const { jwt } = await getMuxClient(account);
    const { playbackSigningSecret, playbackSigningId } = await getAccount(account, await Config.getConfig());

    let baseOptions = {
      keyId: playbackSigningId,
      keySecret: playbackSigningSecret,
      // Uniform 1d: thumbnail/storyboard tokens are baked into server-rendered pages,
      // so a short expiry goes stale mid-session (vivido2-api#145)
      expiration: '1d',
    };

    let params = { width: type === 'thumbnail' ? '512' : '' };

    const token = await jwt.signPlaybackId(playbackId, {
      ...baseOptions,
      // @ts-expect-error This `type` type isn't properly exposed by the Mux SDK
      type: signatureType,
      params,
    });

    return { token };
  },

  async createAssetTextTracks(
    assetId: string,
    tracks: Mux.Video.Assets.AssetCreateTrackParams[],
    account?: string | null
  ) {
    const { video } = await getMuxClient(account);

    return await Promise.all(tracks.map((track) => video.assets.createTrack(assetId, track)));
  },

  async deleteAssetTextTracks(assetId: string, trackIds: string[], account?: string | null) {
    const { video } = await getMuxClient(account);

    return await Promise.all(trackIds.map((id) => video.assets.deleteTrack(assetId, id)));
  },
});

(muxService as any).accountsScoped = true;

export default muxService;

export type MuxService = ReturnType<typeof muxService>;
