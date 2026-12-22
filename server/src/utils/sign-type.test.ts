import { describe, expect, it } from 'vitest';
import { muxSignatureType } from './sign-type';

describe('muxSignatureType (vivido2-api T-082)', () => {
  it('maps our token types to the Mux SDK signature types', () => {
    expect(muxSignatureType('video')).toBe('video');
    expect(muxSignatureType('thumbnail')).toBe('thumbnail');
    expect(muxSignatureType('storyboard')).toBe('storyboard');
    // the animated preview is signed with the gif audience (the SDK knows no "animated")
    expect(muxSignatureType('animated')).toBe('gif');
  });

  it('anything else is no type', () => {
    for (const value of ['gif', 'stats', 'drm_license', 'Video', '', 'constructor', '__proto__', undefined, 7]) {
      expect(muxSignatureType(value)).toBeNull();
    }
  });
});
