import axios from 'axios';
import type { Context } from 'koa';

export interface ImageRequest {
  url: string;
  contentType: string;
}

type Query = Record<string, unknown>;
type Rule = (value: string) => boolean;

const IMAGE_HOST = 'https://image.mux.com';

const IMAGE_CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};
const STORYBOARD_CONTENT_TYPES: Record<string, string> = { vtt: 'text/vtt', json: 'application/json' };

// The route param is a Mux playback ID; the storyboard route may carry ".vtt" / ".json"
const PLAYBACK_PARAM = /^([a-zA-Z0-9_-]{1,128})(?:\.([a-z]{1,5}))?$/;

const seconds: Rule = (value) => /^\d{1,7}(\.\d{1,3})?$/.test(value);
const intBetween =
  (min: number, max: number): Rule =>
  (value) =>
    /^\d{1,5}$/.test(value) && Number(value) >= min && Number(value) <= max;
const oneOf =
  (...allowed: string[]): Rule =>
  (value) =>
    allowed.includes(value);

const TOKEN_RULE: Rule = (value) => /^[A-Za-z0-9._-]{1,4096}$/.test(value);

// mux.com/docs/guides/get-images-from-a-video
const THUMBNAIL_RULES: Record<string, Rule> = {
  token: TOKEN_RULE,
  time: seconds,
  width: intBetween(1, 4096),
  height: intBetween(1, 4096),
  rotate: oneOf('90', '180', '270'),
  fit_mode: oneOf('preserve', 'stretch', 'crop', 'smartcrop', 'pad'),
  flip_v: oneOf('true', 'false'),
  flip_h: oneOf('true', 'false'),
};

const ANIMATED_RULES: Record<string, Rule> = {
  start: seconds,
  end: seconds,
  width: intBetween(1, 640),
  height: intBetween(1, 640),
  fps: intBetween(1, 30),
  token: TOKEN_RULE,
};

const parsePlaybackParam = (param: unknown): { playbackId: string; extension?: string } | null => {
  if (typeof param !== 'string') return null;
  const match = PLAYBACK_PARAM.exec(param);
  return match ? { playbackId: match[1], extension: match[2] } : null;
};

// Present but invalid → null (the whole request is refused). Absent → fallback.
const pickFormat = (value: unknown, allowed: string[], fallback: string): string | null => {
  if (value === undefined) return fallback;
  return typeof value === 'string' && allowed.includes(value) ? value : null;
};

// Only parameters with a rule are forwarded, in rule order. A present value that fails its rule refuses the request.
const collectParams = (query: Query, rules: Record<string, Rule>): URLSearchParams | null => {
  const params = new URLSearchParams();
  for (const [name, rule] of Object.entries(rules)) {
    const value = query[name];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !rule(value)) return null;
    params.append(name, value);
  }
  return params;
};

const withQuery = (base: string, params: URLSearchParams): string => {
  const queryString = params.toString();
  return queryString ? `${base}?${queryString}` : base;
};

export const buildThumbnailRequest = (param: unknown, query: Query): ImageRequest | null => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ['jpg', 'png', 'webp'], 'jpg');
  const params = collectParams(query, THUMBNAIL_RULES);
  if (!parsed || parsed.extension || !format || !params) return null;

  // A fixed parameter order (token last) keeps URLs stable for caches
  const ordered = new URLSearchParams();
  for (const name of ['time', 'width', 'height', 'rotate', 'fit_mode', 'flip_v', 'flip_h', 'token']) {
    const value = params.get(name);
    if (value !== null) ordered.append(name, value);
  }

  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/thumbnail.${format}`, ordered),
    contentType: IMAGE_CONTENT_TYPES[format],
  };
};

export const buildAnimatedRequest = (param: unknown, query: Query): ImageRequest | null => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ['gif', 'webp'], 'gif');
  const params = collectParams(query, ANIMATED_RULES);
  if (!parsed || parsed.extension || !format || !params) return null;

  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/animated.${format}`, params),
    contentType: IMAGE_CONTENT_TYPES[format],
  };
};

export const buildStoryboardRequest = (param: unknown, query: Query): ImageRequest | null => {
  const parsed = parsePlaybackParam(param);
  const format = pickFormat(query.format, ['jpg', 'png', 'webp'], 'webp');
  const tokenParams = collectParams(query, { token: TOKEN_RULE });
  if (!parsed || !format || !tokenParams) return null;

  const extension = parsed.extension ?? 'vtt';
  if (!(extension in STORYBOARD_CONTENT_TYPES)) return null;

  const params = new URLSearchParams({ format });
  const token = tokenParams.get('token');
  if (token !== null) params.append('token', token);

  return {
    url: withQuery(`${IMAGE_HOST}/${parsed.playbackId}/storyboard.${extension}`, params),
    contentType: STORYBOARD_CONTENT_TYPES[extension],
  };
};

type StreamGetter = (url: string, options: Record<string, unknown>) => Promise<{ data: unknown }>;

// Fetches the image from Mux and streams it back. The URL may carry a signed token: it is never logged.
export const proxyMuxImage = async (
  ctx: Context,
  request: ImageRequest | null,
  get: StreamGetter = axios.get
): Promise<void> => {
  if (!request) {
    (ctx as any).badRequest('Invalid image request');
    return;
  }

  try {
    const response = await get(request.url, { responseType: 'stream', timeout: 10000, maxRedirects: 0 });
    ctx.response.set('content-type', request.contentType);
    ctx.body = response.data;
  } catch (error: any) {
    const status = error?.response?.status;

    if (status === 400 || status === 404) {
      ctx.status = 404;
      ctx.body = { error: 'image_not_found' };
      return;
    }

    if (status === 401 || status === 403) {
      ctx.status = 403;
      ctx.body = { error: 'image_forbidden' };
      return;
    }

    strapi.log.error(`[mux-video-uploader] image proxy failed (${status ?? error?.code ?? 'unknown'})`);
    ctx.status = 502;
    ctx.body = { error: 'image_upstream_failed' };
  }
};
