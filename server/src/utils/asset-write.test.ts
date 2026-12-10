import { describe, it, expect } from 'vitest';
import { CREATE_FIELDS, isUploader, isValidAssetTitle, isValidUploadId, pickCreateData } from './asset-write';

describe('asset-write (D09-1, D09-1a, D09-3)', () => {
  it('allows the title and the upload id and nothing else', () => {
    expect(CREATE_FIELDS).toEqual(['title', 'upload_id']);
  });

  it('keeps only the allowed fields', () => {
    expect(
      pickCreateData({
        title: '  My video  ',
        asset_id: 'mux-x',
        playback_id: 'pb-x',
        upload_id: 'up-x',
        signed: true,
        isReady: true,
        asset_data: { passthrough: '{"userId":"1"}' },
        compliance_flags: ['compliant'],
        lesson: 5,
        uploader_user_id: 99,
      })
    ).toEqual({ title: 'My video', upload_id: 'up-x' });
  });

  it('reads a body wrapped in data', () => {
    expect(pickCreateData({ data: { title: 'Wrapped', asset_id: 'mux-x' } })).toEqual({ title: 'Wrapped' });
  });

  it('ignores titles of the wrong type and bodies that are not objects', () => {
    expect(pickCreateData({ title: 42 })).toEqual({});
    expect(pickCreateData({ title: { $ne: null } })).toEqual({});
    expect(pickCreateData(null)).toEqual({});
    expect(pickCreateData('title=x')).toEqual({});
    expect(pickCreateData([{ title: 'x' }])).toEqual({});
  });

  it('passes a sent upload id on unchanged so the caller can refuse a malformed one', () => {
    expect(pickCreateData({ title: 'abc', upload_id: { $ne: null } })).toEqual({
      title: 'abc',
      upload_id: { $ne: null },
    });
    expect(pickCreateData({ title: 'abc', upload_id: null })).toEqual({ title: 'abc' });
    expect(pickCreateData({ title: 'abc', upload_id: undefined })).toEqual({ title: 'abc' });
  });

  it('checks the title against the schema limits', () => {
    expect(isValidAssetTitle('abc')).toBe(true);
    expect(isValidAssetTitle('x'.repeat(255))).toBe(true);
    expect(isValidAssetTitle('ab')).toBe(false);
    expect(isValidAssetTitle('x'.repeat(256))).toBe(false);
    expect(isValidAssetTitle(undefined)).toBe(false);
  });

  it('accepts only an upload id of the Mux id shape', () => {
    expect(isValidUploadId('OA02dANZQ6sCe00QK3K8cl00ZQr3x1Y4yW')).toBe(true);
    expect(isValidUploadId('up-1_x')).toBe(true);
    expect(isValidUploadId('')).toBe(false);
    expect(isValidUploadId('a/b')).toBe(false);
    expect(isValidUploadId(' up-1')).toBe(false);
    expect(isValidUploadId('x'.repeat(129))).toBe(false);
    expect(isValidUploadId(42)).toBe(false);
    expect(isValidUploadId({ $ne: null })).toBe(false);
  });

  it('knows the uploader of a row', () => {
    expect(isUploader({ uploader_user_id: 7 }, 7)).toBe(true);
    expect(isUploader({ uploader_user_id: '7' }, 7)).toBe(true);
    expect(isUploader({ uploader_user_id: 8 }, 7)).toBe(false);
    expect(isUploader({ uploader_user_id: null }, 7)).toBe(false);
    expect(isUploader({}, 7)).toBe(false);
    expect(isUploader(null, 7)).toBe(false);
    expect(isUploader({ uploader_user_id: 0 }, 0)).toBe(false);
  });
});
