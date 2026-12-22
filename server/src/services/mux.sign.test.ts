import { beforeEach, describe, expect, it, vi } from 'vitest';

// vivido2-api T-082: the service signs `animated` with the SDK's `gif` type and refuses an unknown type before any call
const signPlaybackId = vi.fn(async (_id: string, options: any) => `token-${options.type}`);

vi.mock('@mux/mux-node', () => ({
  default: vi.fn().mockImplementation(() => ({ jwt: { signPlaybackId } })),
}));
vi.mock('../../../types/shared-types', () => ({ uploadConfigToNewAssetInput: vi.fn() }));
vi.mock('../utils/text-track-signature', () => ({ resolveTextTrackKey: vi.fn(), signTextTrack: vi.fn() }));
vi.mock('../utils', () => ({ Config: { getConfig: vi.fn(async () => ({})) } }));
vi.mock('../utils/accounts', () => ({
  getAccount: vi.fn(async () => ({
    key: 'DEFAULT',
    accessTokenId: 'id',
    secretKey: 'secret',
    playbackSigningId: 'kid',
    playbackSigningSecret: 'ksecret',
  })),
}));

import muxService, { resetMuxClients } from './mux';

const service = (muxService as any)({ strapi: {} });

beforeEach(() => {
  signPlaybackId.mockClear();
  resetMuxClients();
});

describe('signPlaybackId (T-082)', () => {
  it.each([
    ['video', 'video'],
    ['thumbnail', 'thumbnail'],
    ['storyboard', 'storyboard'],
    ['animated', 'gif'],
  ])('%s is signed as %s', async (type, signed) => {
    await service.signPlaybackId('PLAYBACK', type);
    expect(signPlaybackId).toHaveBeenCalledTimes(1);
    expect(signPlaybackId.mock.calls[0][1]).toMatchObject({ type: signed, keyId: 'kid' });
  });

  it('an unknown type is refused before the SDK is called', async () => {
    for (const type of ['gif', 'stats', 'drm_license', '']) {
      await expect(service.signPlaybackId('PLAYBACK', type)).rejects.toThrow('Invalid or missing type');
    }
    expect(signPlaybackId).not.toHaveBeenCalled();
  });
});
