import { describe, it, expect } from 'vitest';
import { isUploader } from './asset-write';

describe('asset-write (D09-3)', () => {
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
