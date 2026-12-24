import { Context } from 'koa';
import { z } from 'zod';

import { StoredTextTrack, UploadConfig, UploadDataWithoutFile } from '../../../types/shared-types';
import { Config, getService } from '../utils';
import { callMux, requestValidationError, withUploadErrors } from '../utils/errors';
import {
  buildAnimatedRequest,
  buildStoryboardRequest,
  buildThumbnailRequest,
  proxyMuxImage,
} from '../utils/image-proxy';
import { resolveAssetTitle } from '../utils/asset-write';
import {
  AccountNotConfiguredError,
  DEFAULT_ACCOUNT,
  WebhookSecretEntry,
  accountOfAsset,
  accountRowData,
  getAccount,
  webhookSecretsByAccount,
} from '../utils/accounts';
import { parseRequest } from '../utils/parse-json-body';
import { parseOriginList, resolveUploadCorsOrigin } from '../utils/upload-cors';
import { isMuxAssetNotFound, resolveMuxAsset, queryAsset } from '../utils/resolve-mux-asset';
import { storeTextTracks, getMuxTextTrackUrl } from '../utils/text-tracks';
import { deleteConfirmedTextTrack } from '../utils/text-track-cleanup';
import { isValidTextTrackSignature, resolveTextTrackKey } from '../utils/text-track-signature';
import { parseSigningSecrets, toRawBodyString, verifyMuxWebhookSignature } from '../utils/webhook-signature';
import { ASSET_MODEL, TEXT_TRACK_MODEL } from '../utils/types';

// `account` (v3.6.0): the account whose secret verified the event. Rows are looked up only in that
// account, so an event can never change a row of another account. video.live_stream.* events are not
// handled here (the host app has its own live endpoint) and stay ignored.
// Mux track ids that already have a generated-caption row (track_id is set only on those rows)
const storedTrackIds = async (trackIds: string[]): Promise<Set<string>> => {
  const ids = trackIds.filter((id) => typeof id === 'string' && id.length > 0);
  if (ids.length === 0) return new Set();
  const rows: Array<{ track_id?: string | null }> = await strapi.db
    .query(TEXT_TRACK_MODEL)
    .findMany({ where: { track_id: { $in: ids } }, select: ['track_id'] });
  return new Set(rows.map((row) => row.track_id).filter((id): id is string => typeof id === 'string'));
};

const processWebhookEvent = async (webhookEvent: any, account: string = DEFAULT_ACCOUNT) => {
  const { type, data } = webhookEvent;

  switch (type) {
    // Handle video.upload.asset_created webhook
    case 'video.upload.asset_created': {
      try {
        const muxAsset = await resolveMuxAsset({ upload_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: { asset_id: data.asset_id },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.upload.asset_created webhook - no matching upload_id: ${data.id}`);
        return undefined;
      }
    }
    // Handle video.asset.ready webhook
    case 'video.asset.ready': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: {
              playback_id: data.playback_ids[0].id,
              duration: data.duration,
              aspect_ratio: data.aspect_ratio,
              isReady: true,
              asset_data: data,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.ready webhook - no matching asset_id: ${data.id}`);
        return undefined;
      }
    }
    // Handle asset updated webhook (e.g., when static renditions status changes)
    case 'video.asset.updated': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: data,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.updated webhook - no matching asset_id: ${data.id}`);
        return undefined;
      }
    }
    // Handle legacy static_renditions.ready webhook (deprecated mp4_support)
    case 'video.asset.static_renditions.ready': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: data,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.static_renditions.ready webhook - no matching asset_id: ${data.id}`);
        return undefined;
      }
    }
    // Handle new static_rendition.ready webhook (static_renditions API)
    case 'video.asset.static_rendition.ready': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated static renditions
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.ready webhook - no matching asset_id: ${data.asset_id}`
        );
        return undefined;
      }
    }
    // Handle static_rendition.created webhook
    case 'video.asset.static_rendition.created': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated static renditions
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.created webhook - no matching asset_id: ${data.asset_id}`
        );
        return undefined;
      }
    }
    // Handle static_rendition.errored webhook
    case 'video.asset.static_rendition.errored': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated static renditions
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.errored webhook - no matching asset_id: ${data.asset_id}`
        );
        return undefined;
      }
    }
    // Handle static_rendition.skipped webhook
    case 'video.asset.static_rendition.skipped': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated static renditions
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.skipped webhook - no matching asset_id: ${data.asset_id}`
        );
        return undefined;
      }
    }
    // Handle static_rendition.deleted webhook
    case 'video.asset.static_rendition.deleted': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated static renditions
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);
        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(
          `INFO: Skipping video.asset.static_rendition.deleted webhook - no matching asset_id: ${data.asset_id}`
        );
        return undefined;
      }
    }
    case 'video.upload.errored': {
      try {
        const muxAsset = await resolveMuxAsset({ upload_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: {
              error_message: `There was an unexpected error during upload`,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.upload.errored webhook - no matching upload_id: ${data.id}`);
        return undefined;
      }
    }
    case 'video.asset.errored': {
      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.id }, account);
        return [
          muxAsset.id,
          {
            data: {
              error_message: `${data.errors.type}: ${data.errors.messages[0] || ''}`,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.errored webhook - no matching asset_id: ${data.id}`);
        return undefined;
      }
    }
    // Handle video.asset.track.ready webhook
    case 'video.asset.track.ready': {
      await deleteConfirmedTextTrack(data);

      try {
        const muxAsset = await resolveMuxAsset({ asset_id: data.asset_id }, account);
        // Fetch the complete asset data from Mux API to get updated tracks
        const completeAssetData = await getService('mux').getAssetById(data.asset_id, account);

        // Create text track records for generated tracks (auto-captions)
        if (completeAssetData.tracks) {
          const newTextTracks = completeAssetData.tracks.filter(
            (track: any) =>
              track.type === 'text' &&
              track.text_type === 'subtitles' &&
              track.status === 'ready' &&
              track.text_source === 'generated_vod'
          );

          // A track event repeats every ready track of the asset: store only tracks without a row yet (DF-665)
          const alreadyStored = await storedTrackIds(newTextTracks.map((track: any) => track.id));
          const unstoredTracks = newTextTracks.filter((track: any) => !alreadyStored.has(track.id));

          if (unstoredTracks.length > 0) {
            try {
              // Get signed token if asset is signed
              const signedToken = muxAsset.signed
                ? (await getService('mux').signPlaybackId(muxAsset.playback_id, 'video', account)).token
                : undefined;

              // Fetch track content from Mux and convert to ParsedCustomTextTrack format
              const tracksToStore = await Promise.all(
                unstoredTracks.map(async (track: any) => {
                  try {
                    // Get track content from Mux
                    const trackUrl = getMuxTextTrackUrl({
                      playback_id: muxAsset.playback_id,
                      track: { id: track.id },
                      signedToken,
                    });

                    const response = await fetch(trackUrl);
                    if (!response.ok) {
                      throw new Error(`Failed to fetch track: ${response.statusText}`);
                    }

                    const contents = await response.text();
                    const contentLength = response.headers.get('content-length');

                    return {
                      name: track.name,
                      language_code: track.language_code,
                      closed_captions: track.closed_captions || false,
                      track_id: track.id,
                      asset_id: data.asset_id,
                      file: {
                        contents,
                        type: 'text/vtt',
                        name: `${track.name}.vtt`,
                        size: contentLength ? parseInt(contentLength) : contents.length,
                      },
                    };
                  } catch (fetchError) {
                    console.log(`INFO: Failed to fetch content for track ${track.id}:`, fetchError);
                    // Return null to skip this track
                    return null;
                  }
                })
              );

              // Filter out failed tracks and use existing storeTextTracks function
              const validTracks = tracksToStore.filter((track) => track !== null);
              if (validTracks.length > 0) {
                await storeTextTracks(validTracks);
              }
            } catch (trackError) {
              console.log(`INFO: Failed to store text tracks:`, trackError);
            }
          }
        }

        return [
          muxAsset.id,
          {
            data: {
              asset_data: completeAssetData,
            },
          },
        ] as const;
      } catch (error) {
        // DF-608: only an unknown asset is skipped; a database error answers 500 so Mux retries
        if (!isMuxAssetNotFound(error)) throw error;
        console.log(`INFO: Skipping video.asset.track.ready webhook - no matching asset_id: ${data.asset_id}`);
        return undefined;
      }
    }
    // Mux could not use the subtitle file: the temporary row is of no use any more
    case 'video.asset.track.errored': {
      await deleteConfirmedTextTrack(data);
      return undefined;
    }
    default:
      return undefined;
  }
};

/**
 * Get a thumbnail from a video
 * @docs https://www.mux.com/docs/guides/get-images-from-a-video
 * @param {string} documentId - The ID of the video to get the thumbnail from
 * @param {string} token - The token to use to get the thumbnail
 * @param {string} time - The time of the thumbnail to get
 * @param {string} width - The width of the thumbnail to get
 * @param {string} height - The height of the thumbnail to get
 * @param {string} rotate - The rotation of the thumbnail to get
 * @param {string} fit_mode - The fit mode of the thumbnail to get
 * @param {string} flip_v - The flip vertical of the thumbnail to get
 * @param {string} flip_h - The flip horizontal of the thumbnail to get
 * @param {string} format - The format of the thumbnail to get
 */
const thumbnail = async (ctx: Context) => {
  await proxyMuxImage(ctx, buildThumbnailRequest(ctx.params.documentId, ctx.query));
};

/**
 * Get a storyboard from a video
 * @docs https://www.mux.com/docs/guides/player-advanced-usage#custom-storyboards
 * @param {string} documentId - The ID of the video to get the storyboard from
 * @param {string} token - The token to use to get the storyboard
 * @param {string} format - The format of the storyboard to get
 * @returns {Promise<void>}
 */
const storyboard = async (ctx: Context) => {
  await proxyMuxImage(ctx, buildStoryboardRequest(ctx.params.documentId, ctx.query));
};

/**
 * Get an animated GIF or WebP from a video
 * @docs https://www.mux.com/docs/guides/get-images-from-a-video#get-an-animated-gif-from-a-video
 * @param {string} documentId - The ID of the video to get the animated GIF or WebP from
 * @param {string} token - The token to use to get the animated GIF or WebP
 * @param {string} start - The start time of the animated GIF or WebP
 * @param {string} end - The end time of the animated GIF or WebP
 * @param {string} width - The width of the animated GIF or WebP
 * @param {string} height - The height of the animated GIF or WebP
 */
const animated = async (ctx: Context) => {
  await proxyMuxImage(ctx, buildAnimatedRequest(ctx.params.documentId, ctx.query));
};

async function parseUploadRequest(ctx: Context) {
  const params = parseRequest(ctx, UploadDataWithoutFile, null, null);

  const config = UploadConfig.safeParse(params.body);

  if (!config.success) {
    throw requestValidationError('body', config.error);
  }

  const { custom_text_tracks = [] } = config.data;

  const storedTextTracks = await storeTextTracks(custom_text_tracks);

  return {
    storedTextTracks,
    config: config.data,
    params,
  };
}

// The account of a new upload: set by the host app (e.g. from the uploader's profile) before the handler
// runs; admin-panel uploads and hosts that set nothing use DEFAULT. Checked before anything is stored.
const resolveUploadAccount = async (ctx: Context): Promise<string> => {
  const requested = (ctx.state as any)?.muxAccount;
  const account = await getAccount(requested === undefined ? null : requested, await Config.getConfig());
  return account.key;
};

const postDirectUpload = async (ctx: Context) => {
  const account = await resolveUploadAccount(ctx);
  const { config, storedTextTracks, params } = await parseUploadRequest(ctx);

  const pluginConfig = await Config.getConfig();
  const corsOrigin = resolveUploadCorsOrigin(
    ctx.request.header.origin,
    parseOriginList(pluginConfig.uploadCorsOrigins),
    ctx.request.host
  );

  if (!corsOrigin) {
    strapi.log.error(
      '[mux-video-uploader] uploadCorsOrigins is empty and the request is not from the admin panel — refusing to create a direct upload (a wildcard cors_origin is never used)'
    );
    ctx.status = 500;
    ctx.body = {
      data: null,
      error: { status: 500, name: 'ConfigurationError', message: 'upload_cors_not_configured' },
    };
    return;
  }

  const result = await callMux(() =>
    getService('mux').getDirectUploadUrl({
      config,
      storedTextTracks,
      corsOrigin,
      account,
    })
  );

  const data = {
    title: resolveAssetTitle(params.body?.title),
    upload_id: result.id,
    ...config,
    ...accountRowData(account),
  };

  await strapi.documents(ASSET_MODEL).create({ data });

  ctx.send(result);
};

const postRemoteUpload = async (ctx: Context) => {
  const account = await resolveUploadAccount(ctx);
  const { config, storedTextTracks, params } = await parseUploadRequest(ctx);

  if (params.body?.upload_type !== 'url' || !params.body.url) {
    // ctx.badRequest's type seems to be off - we're following the official example: https://docs.strapi.io/dev-docs/error-handling#controllers-and-middlewares
    (ctx as any).badRequest('ValidationError', { errors: { url: ['url cannot be empty'] } });

    return;
  }

  const { url } = params.body;
  const result = await callMux(() => getService('mux').createRemoteAsset({ config, storedTextTracks, url, account }));

  const data = {
    asset_id: result.id,
    title: resolveAssetTitle(params.body?.title),
    url,
    ...config,
    ...accountRowData(account),
  };

  await strapi.documents(ASSET_MODEL).create({ data });

  ctx.send(result);
};

const deleteMuxAsset = async (ctx: Context) => {
  const { params, query } = parseRequest(
    ctx,
    null,
    z.object({ documentId: z.string().or(z.number()) }),
    z.object({ delete_on_mux: z.string().or(z.boolean()).default(true) })
  );

  // Ensure that the mux-asset entry exists for the id
  const muxAsset = await queryAsset(ASSET_MODEL, params.documentId, 'findOne');

  if (!muxAsset) {
    ctx.notFound('mux-asset.notFound');
    return;
  }

  // Get asset_id, upload_id and the account before deletion
  const { asset_id, upload_id } = muxAsset;
  const account = accountOfAsset(muxAsset);

  // Delete mux-asset entry
  const deleteRes = await queryAsset(ASSET_MODEL, params.documentId, 'delete');
  if (!deleteRes) {
    ctx.send({ success: false });
    return;
  }
  const result = { success: true, deletedOnMux: false };

  // If the directive exists deleting the Asset from Mux
  if (query.delete_on_mux) {
    try {
      // Resolve the asset_id
      // - Use the asset_id that was available on the deleted mux-asset entry
      // - Else, resolve it from Mux using the upload_id
      const assetId = asset_id !== '' ? asset_id : (await getService('mux').getAssetByUploadId(upload_id, account)).id;

      const deletedOnMux = await getService('mux').deleteAsset(assetId, account);

      result.deletedOnMux = deletedOnMux;
    } catch (err) {}
  }

  ctx.send(result);
};

const UNPARSED_BODY = Symbol.for('unparsedBody');

// Refused requests get a fixed body; the reason goes to the log only
const WEBHOOK_CONFIG_FAILURES = ['missing_secret', 'missing_raw_body'];

// The secrets a webhook path accepts, each with its account (v3.6.0); null = unknown account
// - legacy path (no :account): every statically configured secret (accounts first, then the legacy list)
// - /webhook-handler/DEFAULT: the legacy list without secrets that belong to another account
// - /webhook-handler/<KEY>: only that account's webhookSigningSecret (static map or resolveAccount)
const webhookSecretsForPath = async (
  requested: unknown,
  config: Awaited<ReturnType<typeof Config.getConfig>>
): Promise<WebhookSecretEntry[] | null> => {
  if (requested === undefined) return webhookSecretsByAccount(config);

  let account;
  try {
    account = await getAccount(requested as string, config);
  } catch (error) {
    if (error instanceof AccountNotConfiguredError) return null;
    throw error;
  }

  if (account.key === DEFAULT_ACCOUNT) {
    return webhookSecretsByAccount(config).filter((entry) => entry.account === DEFAULT_ACCOUNT);
  }
  return parseSigningSecrets(account.webhookSigningSecret).map((secret) => ({ secret, account: account.key }));
};

const muxWebhookHandler = async (ctx: Context) => {
  const body = ctx.request.body as any;
  const config = await Config.getConfig();
  const mode = config.webhookSignatureMode === 'warn' ? 'warn' : 'enforce';
  const requested = (ctx.params as any)?.account;

  const candidates = await webhookSecretsForPath(requested, config);
  if (candidates === null) {
    // Same answer for an invalid and an unknown key; the parameter is not echoed
    strapi.log.warn('mux-video-uploader: webhook for an unknown Mux account refused (404)');
    ctx.status = 404;
    ctx.body = { error: 'unknown_mux_account' };
    return;
  }

  // Mux signs the exact bytes it sent: verify against the raw body, never a re-serialised object.
  // Needs `strapi::body` with `includeUnparsed: true` in the host app.
  const verification = verifyMuxWebhookSignature({
    rawBody: toRawBodyString(body?.[UNPARSED_BODY]),
    header: ctx.request.headers['mux-signature'],
    secrets: candidates.map((entry) => entry.secret),
  });

  if (verification.valid === false) {
    const where = requested === undefined ? '' : ` (account ${requested})`;
    const message = `mux-video-uploader: webhook signature check failed (${verification.reason}), mode=${mode}${where}`;
    if (WEBHOOK_CONFIG_FAILURES.includes(verification.reason)) {
      strapi.log.error(message);
    } else {
      strapi.log.warn(message);
    }

    if (mode === 'enforce') {
      ctx.status = verification.reason === 'missing_header' ? 401 : 403;
      ctx.body = { error: 'invalid_webhook_signature' };
      return;
    }
  }

  // The account path names the account; on the legacy path the matched secret tells it.
  // An unverified event (warn mode only) on the legacy path is processed as DEFAULT, as before 3.6.0.
  const account =
    requested !== undefined
      ? (candidates[0]?.account ?? String(requested))
      : verification.valid
        ? candidates[verification.matchedIndex].account
        : DEFAULT_ACCOUNT;

  try {
    const outcome = await processWebhookEvent(body, account);

    if (outcome === undefined) {
      ctx.send('ignored');
    } else {
      const [id, params] = outcome;

      const result = await queryAsset(ASSET_MODEL, id, 'update', { data: params.data });

      ctx.send(result);
    }
  } catch (error) {
    strapi.log.error('Webhook processing failed:', error);
    // 500 so Mux sends the event again. Strapi's ctx.send(data, status = 200) sets the status itself:
    // the status must be its second argument, a ctx.status set before it is overwritten (DF-608).
    ctx.send({ error: 'Webhook processing failed' }, 500);
  }
};

// Read by the host app: it refuses webhooks when this marker is missing (same pattern as entitlementGated)
(muxWebhookHandler as any).signatureVerified = true;
// v3.6.0: per-account webhook path, a webhook changes only rows of the verified account
(muxWebhookHandler as any).accountsScoped = true;

const SIGNABLE_TYPES = ['video', 'thumbnail', 'storyboard', 'animated'];
// Storyboard is a frame grid of the whole video, so it is gated like video;
// thumbnail/animated stay public (cards and hover previews shown to non-buyers).
const GATED_TYPES = ['video', 'storyboard'];

// Resolves the lesson/course owning an asset, preferring the given publication status.
// Queried from the content side (documents API) so draft vs published is explicit.
const resolveOwningContent = async (assetDocumentId: string, relations: string[], status: 'published' | 'draft') => {
  for (const entityType of relations) {
    const entity = await (strapi.documents as any)(`api::${entityType}.${entityType}`).findFirst({
      status,
      filters: { mux_asset: { documentId: { $eq: assetDocumentId } } },
      fields: ['documentId', 'pricing', 'deleted_at'],
      populate: { profile: { fields: ['documentId'], populate: { user: { fields: ['id'] } } } },
    });
    if (entity) return { entityType, entity };
  }
  return undefined;
};

// Tokens are only minted for stored assets; video/storyboard for paid, unpublished or
// soft-deleted lesson/course content additionally require an admin, the owner, or (for
// live paid content) an entitled buyer — stock signed any playback ID unauthenticated
// (vivido2-api#50, #145).
const signMuxPlaybackId = async (ctx: Context) => {
  const { documentId: playbackId } = ctx.params;
  const { type } = ctx.query;

  if (typeof type !== 'string' || !SIGNABLE_TYPES.includes(type)) {
    ctx.badRequest('Invalid or missing type');
    return;
  }

  // The route param is a Mux playback ID, not a Strapi documentId.
  const asset = await strapi.db.query(ASSET_MODEL).findOne({ where: { playback_id: playbackId } });

  if (!asset) {
    ctx.notFound('mux-asset.notFound');
    return;
  }

  // Content relations exist only when the host app extends the mux-asset schema;
  // playlist/profile-owned and unrelated assets have no entitlement model and stay public.
  const attributes = strapi.contentType(ASSET_MODEL as any)?.attributes ?? {};
  const contentRelations = ['lesson', 'course'].filter((relation) => relation in attributes);

  if (GATED_TYPES.includes(type) && contentRelations.length > 0) {
    const published = await resolveOwningContent(asset.documentId, contentRelations, 'published');
    const owning = published ?? (await resolveOwningContent(asset.documentId, contentRelations, 'draft'));

    if (owning) {
      const { entity, entityType } = owning;
      // Only live (published, not soft-deleted) content can be free or bought;
      // drafts and deleted content are owner/admin-only regardless of pricing.
      const isLive = Boolean(published) && !entity.deleted_at;
      const isFree = isLive && Array.isArray(entity.pricing) && entity.pricing.includes('free');

      if (!isFree) {
        // Strapi admin-panel operators (admin auth strategy) bypass entitlement.
        const isAdminPanel = ctx.state.auth?.strategy?.name === 'admin';

        if (!isAdminPanel) {
          const user = ctx.state.user;

          if (!user) {
            ctx.unauthorized();
            return;
          }

          const isAdmin = user.role?.type === 'admin';
          const isOwner = entity.profile?.user?.id === user.id;

          if (!isAdmin && !isOwner) {
            let entitled = false;

            if (isLive) {
              const entitlementService = (strapi as any).services?.['api::entitlement.entitlement'];

              // Fail closed: paid content in a host app without the entitlement service stays unsigned
              if (typeof entitlementService?.checkPaidSingle !== 'function') {
                strapi.log.warn(
                  'signMuxPlaybackId: api::entitlement.entitlement.checkPaidSingle unavailable — refusing to sign paid content'
                );
              } else {
                entitled = await entitlementService.checkPaidSingle(user, entity.documentId, entityType);
              }
            }

            if (!entitled) {
              ctx.forbidden();
              return;
            }
          }
        }
      }
    }
  }

  // Signed with the signing key of the asset's account; an account configured nowhere signs nothing
  let result;
  try {
    result = await getService('mux').signPlaybackId(playbackId, type, accountOfAsset(asset));
  } catch (error) {
    if (!(error instanceof AccountNotConfiguredError)) throw error;
    strapi.log.error(
      `mux-video-uploader: cannot sign playback id — account ${error.account ?? '(invalid)'} is not configured`
    );
    ctx.status = 503;
    ctx.body = {
      data: null,
      error: { status: 503, name: 'ServiceUnavailableError', message: 'mux_account_not_configured' },
    };
    return;
  }

  ctx.send(result);
};

// Marker for host apps: lets the vivido2-api strapi-server.ts extension detect this
// patched plugin version and fail closed when an ungated version is installed instead.
(signMuxPlaybackId as any).entitlementGated = true;

/**
 * Returns a text track stored in Strapi so Mux can download and parse it as an asset's subtitle/captions
 * For custom text tracks only.
 * @docs https://docs.mux.com/guides/add-subtitles-to-your-videos
 **/
const textTrack = async (ctx: Context) => {
  const { documentId } = ctx.params;
  const { expires, signature } = ctx.query;

  // Mux is the only caller: it gets a signed URL that expires (decision D09-5).
  // Everything else gets the same 404 as a missing row.
  let allowed = false;
  try {
    allowed = isValidTextTrackSignature(resolveTextTrackKey(await Config.getConfig()), documentId, expires, signature);
  } catch {
    allowed = false;
  }

  if (!allowed) {
    ctx.notFound('mux-text-track.notFound');
    return;
  }

  const track = (await queryAsset(TEXT_TRACK_MODEL, documentId, 'findOne')) as StoredTextTrack | undefined;

  if (!track) {
    ctx.notFound('mux-text-track.notFound');
    return;
  }

  const contentType = `${track.file.type}; charset=utf-8`;
  ctx.set({ 'Content-Type': contentType, 'Content-Disposition': `attachment; filename=${track.file.name}` });
  ctx.type = `${track.file.type}; charset=utf-8`;
  ctx.body = track.file.contents;
};

export default {
  // Validation errors (400) pass through; a failing Mux call answers 502 mux_upload_failed,
  // any other unexpected error (database …) a fixed 500. Neither carries the original text.
  postDirectUpload: withUploadErrors('mux.postDirectUpload', postDirectUpload),
  postRemoteUpload: withUploadErrors('mux.postRemoteUpload', postRemoteUpload),
  deleteMuxAsset,
  muxWebhookHandler,
  thumbnail,
  storyboard,
  signMuxPlaybackId,
  textTrack,
  animated,
};
