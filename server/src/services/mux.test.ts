import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  // shared-types → text-tracks reads strapi.config at import time
  (globalThis as any).strapi = {
    config: { server: { url: 'https://api.test' } },
    contentType: () => ({ attributes: {} }),
  };
  const instances: any[] = [];
  const MuxMock = vi.fn().mockImplementation(function (this: any, options: any) {
    this.options = options;
    this.video = {
      assets: {
        retrieve: vi.fn(async (id: string) => ({ id, via: options.tokenId })),
        list: vi.fn(async () => ({ data: [{ id: 'from-upload', via: options.tokenId }] })),
        delete: vi.fn(async () => undefined),
        create: vi.fn(async () => ({ id: 'remote-asset', via: options.tokenId })),
        createTrack: vi.fn(async (_id: string, track: any) => ({ ...track, via: options.tokenId })),
        deleteTrack: vi.fn(async () => undefined),
      },
      uploads: { create: vi.fn(async () => ({ id: 'up-1', via: options.tokenId })) },
    };
    this.jwt = { signPlaybackId: vi.fn(async () => `token-by-${options.tokenId}`) };
    instances.push(this);
  });
  return { getConfig: vi.fn(), MuxMock, instances };
});

vi.mock('@mux/mux-node', () => ({ default: mocks.MuxMock }));
vi.mock('../utils', () => ({ Config: { getConfig: mocks.getConfig } }));

import muxService, { getMuxClient, resetMuxClients } from './mux';
import { AccountNotConfiguredError } from '../utils/accounts';

const LEGACY = {
  accessTokenId: 'tok-default',
  secretKey: 'sec-default',
  playbackSigningId: 'sig-default',
  playbackSigningSecret: 'sigsec-default',
};
const ERGOBODY = {
  accessTokenId: 'tok-ergo',
  secretKey: 'sec-ergo',
  playbackSigningId: 'sig-ergo',
  playbackSigningSecret: 'sigsec-ergo',
};

const UPLOAD_CONFIG = {
  signed: true,
  mp4_support: 'none',
  max_resolution_tier: '1080p',
  video_quality: 'basic',
} as any;

const lastClient = () => mocks.instances[mocks.instances.length - 1];

describe('mux service — accounts (v3.6.0)', () => {
  beforeEach(() => {
    mocks.MuxMock.mockClear();
    mocks.instances.length = 0;
    resetMuxClients();
    mocks.getConfig.mockReset().mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY } });
  });

  it('accountsScoped marker is set on the service factory and its instance', () => {
    expect((muxService as any).accountsScoped).toBe(true);
    expect((muxService() as any).accountsScoped).toBe(true);
  });

  it('getMuxClient(key) builds the client with that account credentials (cached per key)', async () => {
    const ergo = await getMuxClient('ERGOBODY');
    expect(mocks.MuxMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ tokenId: 'tok-ergo', tokenSecret: 'sec-ergo' })
    );
    const byDefault = await getMuxClient();
    expect(mocks.MuxMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ tokenId: 'tok-default', tokenSecret: 'sec-default' })
    );

    expect(await getMuxClient('ERGOBODY')).toBe(ergo);
    expect(await getMuxClient('DEFAULT')).toBe(byDefault);
    expect(await getMuxClient(null)).toBe(byDefault);
    expect(mocks.MuxMock).toHaveBeenCalledTimes(2);
  });

  it('a changed credential builds a new client for that key', async () => {
    const first = await getMuxClient('ERGOBODY');
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY: { ...ERGOBODY, secretKey: 'rotated' } } });
    const second = await getMuxClient('ERGOBODY');
    expect(second).not.toBe(first);
    expect(mocks.MuxMock).toHaveBeenLastCalledWith(expect.objectContaining({ tokenSecret: 'rotated' }));
  });

  it('an unknown account fails with AccountNotConfiguredError and builds no client', async () => {
    await expect(getMuxClient('NOPE')).rejects.toBeInstanceOf(AccountNotConfiguredError);
    await expect(muxService().getAssetById('a', 'NOPE')).rejects.toBeInstanceOf(AccountNotConfiguredError);
    expect(mocks.MuxMock).not.toHaveBeenCalled();
  });

  it('signPlaybackId(playbackId, type, key) signs with that account key id / secret; 1-day expiry unchanged', async () => {
    const service = muxService();

    expect(await service.signPlaybackId('pb-1', 'video', 'ERGOBODY')).toEqual({ token: 'token-by-tok-ergo' });
    expect(lastClient().jwt.signPlaybackId).toHaveBeenCalledWith('pb-1', {
      keyId: 'sig-ergo',
      keySecret: 'sigsec-ergo',
      expiration: '1d',
      type: 'video',
      params: { width: '' },
    });

    expect(await service.signPlaybackId('pb-2', 'thumbnail')).toEqual({ token: 'token-by-tok-default' });
    expect(lastClient().jwt.signPlaybackId).toHaveBeenCalledWith('pb-2', {
      keyId: 'sig-default',
      keySecret: 'sigsec-default',
      expiration: '1d',
      type: 'thumbnail',
      params: { width: '512' },
    });
  });

  it('getAssetById / getAssetByUploadId / deleteAsset / createAssetTextTracks / deleteAssetTextTracks take the asset row account', async () => {
    const service = muxService();

    expect(await service.getAssetById('as-1', 'ERGOBODY')).toMatchObject({ id: 'as-1', via: 'tok-ergo' });
    expect(await service.getAssetByUploadId('up-1', 'ERGOBODY')).toMatchObject({ via: 'tok-ergo' });
    expect(await service.deleteAsset('as-1', 'ERGOBODY')).toBe(true);
    const ergo = lastClient();
    expect(ergo.options.tokenId).toBe('tok-ergo');
    expect(ergo.video.assets.delete).toHaveBeenCalledWith('as-1');

    const created = await service.createAssetTextTracks('as-1', [{ type: 'text' } as any], 'ERGOBODY');
    expect(created).toEqual([{ type: 'text', via: 'tok-ergo' }]);
    await service.deleteAssetTextTracks('as-1', ['t1', 't2'], 'ERGOBODY');
    expect(ergo.video.assets.deleteTrack).toHaveBeenCalledWith('as-1', 't1');
    expect(ergo.video.assets.deleteTrack).toHaveBeenCalledWith('as-1', 't2');

    // No key → DEFAULT, exactly the v3.5.1 calls
    expect(await service.getAssetById('as-2')).toMatchObject({ via: 'tok-default' });
  });

  it('getDirectUploadUrl / createRemoteAsset use the given account, else DEFAULT', async () => {
    const service = muxService();

    const upload = await service.getDirectUploadUrl({
      config: UPLOAD_CONFIG,
      storedTextTracks: [],
      corsOrigin: 'https://app.test',
      account: 'ERGOBODY',
    });
    expect(upload).toMatchObject({ via: 'tok-ergo' });

    const remote = await service.createRemoteAsset({
      url: 'https://files.test/v.mp4',
      config: UPLOAD_CONFIG,
      storedTextTracks: [],
    });
    expect(remote).toMatchObject({ via: 'tok-default' });
  });

  it('the source header still names the plugin version', async () => {
    await getMuxClient();
    expect(mocks.MuxMock.mock.calls[0][0].defaultHeaders['x-source-platform']).toMatch(/^Strapi CMS \| \d+\.\d+\.\d+/);
  });
});
