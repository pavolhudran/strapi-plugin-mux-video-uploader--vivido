import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAnimatedRequest, buildStoryboardRequest, buildThumbnailRequest, proxyMuxImage } from './image-proxy';

const ID = 'a1B2c3D4e5F6g7H8';

describe('buildThumbnailRequest', () => {
  it('defaults to jpg with the right MIME type', () => {
    expect(buildThumbnailRequest(ID, {})).toEqual({
      url: `https://image.mux.com/${ID}/thumbnail.jpg`,
      contentType: 'image/jpeg',
    });
  });

  it('forwards only known, valid parameters', () => {
    const request = buildThumbnailRequest(ID, {
      format: 'webp',
      width: '1200',
      height: '630',
      fit_mode: 'crop',
      time: '12.5',
      evil: 'x',
    });
    expect(request?.contentType).toBe('image/webp');
    expect(request?.url).toBe(
      `https://image.mux.com/${ID}/thumbnail.webp?time=12.5&width=1200&height=630&fit_mode=crop`
    );
  });

  it('refuses an unknown format, a bad id and invalid values', () => {
    expect(buildThumbnailRequest(ID, { format: 'exe' })).toBeNull();
    expect(buildThumbnailRequest('../../etc', {})).toBeNull();
    expect(buildThumbnailRequest(`${ID}/thumbnail.jpg?x=`, {})).toBeNull();
    expect(buildThumbnailRequest(ID, { width: '99999' })).toBeNull();
    expect(buildThumbnailRequest(ID, { rotate: '45' })).toBeNull();
    expect(buildThumbnailRequest(ID, { width: ['1', '2'] })).toBeNull();
    expect(buildThumbnailRequest(ID, { token: 'a b' })).toBeNull();
  });

  it('forwards a signed token', () => {
    expect(buildThumbnailRequest(ID, { token: 'eyJhbGciOi.J9.sig-_' })?.url).toBe(
      `https://image.mux.com/${ID}/thumbnail.jpg?token=eyJhbGciOi.J9.sig-_`
    );
  });
});

describe('buildAnimatedRequest', () => {
  it('defaults to gif and enforces the Mux limits', () => {
    expect(buildAnimatedRequest(ID, {})).toEqual({
      url: `https://image.mux.com/${ID}/animated.gif`,
      contentType: 'image/gif',
    });
    expect(buildAnimatedRequest(ID, { format: 'webp', fps: '30', width: '640' })?.url).toBe(
      `https://image.mux.com/${ID}/animated.webp?width=640&fps=30`
    );
    expect(buildAnimatedRequest(ID, { fps: '60' })).toBeNull();
    expect(buildAnimatedRequest(ID, { width: '641' })).toBeNull();
    expect(buildAnimatedRequest(ID, { format: 'jpg' })).toBeNull();
  });
});

describe('buildStoryboardRequest', () => {
  it('accepts the id with or without an extension', () => {
    expect(buildStoryboardRequest(ID, {})).toEqual({
      url: `https://image.mux.com/${ID}/storyboard.vtt?format=webp`,
      contentType: 'text/vtt',
    });
    expect(buildStoryboardRequest(`${ID}.json`, { format: 'jpg' })).toEqual({
      url: `https://image.mux.com/${ID}/storyboard.json?format=jpg`,
      contentType: 'application/json',
    });
  });

  it('refuses an unknown extension or image format', () => {
    expect(buildStoryboardRequest(`${ID}.exe`, {})).toBeNull();
    expect(buildStoryboardRequest(ID, { format: 'gif' })).toBeNull();
  });
});

describe('proxyMuxImage', () => {
  const request = { url: `https://image.mux.com/${ID}/thumbnail.jpg?token=secret-token`, contentType: 'image/jpeg' };
  let ctx: any;
  let log: { error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    log = { error: vi.fn() };
    vi.stubGlobal('strapi', { log });
    ctx = { status: 200, body: undefined, response: { set: vi.fn() }, badRequest: vi.fn() };
  });

  it('answers 400 for an invalid request without calling Mux', async () => {
    const get = vi.fn();
    await proxyMuxImage(ctx, null, get);
    expect(ctx.badRequest).toHaveBeenCalledWith('Invalid image request');
    expect(get).not.toHaveBeenCalled();
  });

  it('streams the image with the fixed content type', async () => {
    const get = vi.fn().mockResolvedValue({ data: 'stream' });
    await proxyMuxImage(ctx, request, get);
    expect(get).toHaveBeenCalledWith(request.url, { responseType: 'stream', timeout: 10000, maxRedirects: 0 });
    expect(ctx.response.set).toHaveBeenCalledWith('content-type', 'image/jpeg');
    expect(ctx.body).toBe('stream');
  });

  it('maps a Mux 404 to 404 and a Mux 403 to 403', async () => {
    await proxyMuxImage(ctx, request, vi.fn().mockRejectedValue({ response: { status: 404 } }));
    expect(ctx.status).toBe(404);
    expect(ctx.body).toEqual({ error: 'image_not_found' });

    await proxyMuxImage(ctx, request, vi.fn().mockRejectedValue({ response: { status: 403 } }));
    expect(ctx.status).toBe(403);
    expect(ctx.body).toEqual({ error: 'image_forbidden' });
  });

  it('maps everything else to 502 and never logs the token', async () => {
    await proxyMuxImage(ctx, request, vi.fn().mockRejectedValue({ code: 'ECONNRESET' }));
    expect(ctx.status).toBe(502);
    expect(ctx.body).toEqual({ error: 'image_upstream_failed' });
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('secret-token');
  });
});
