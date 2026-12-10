import { describe, expect, it } from 'vitest';
import { parseOriginList, resolveUploadCorsOrigin } from './upload-cors';

describe('parseOriginList', () => {
  it('reads a comma list or an array and normalises to origins', () => {
    expect(parseOriginList('https://app.example.com/, http://localhost:3000')).toEqual([
      'https://app.example.com',
      'http://localhost:3000',
    ]);
    expect(parseOriginList(['https://APP.example.com', 'https://app.example.com/path'])).toEqual([
      'https://app.example.com',
    ]);
  });

  it('drops the wildcard and anything that is not an http(s) origin', () => {
    expect(parseOriginList('*, null, ftp://x.example, javascript:alert(1), https://ok.example')).toEqual([
      'https://ok.example',
    ]);
    expect(parseOriginList(undefined)).toEqual([]);
    expect(parseOriginList(42)).toEqual([]);
  });
});

describe('resolveUploadCorsOrigin', () => {
  const allowed = ['https://app.example.com', 'https://www.example.com'];
  const HOST = 'api.example.com';

  it('uses the request origin when it is on the list', () => {
    expect(resolveUploadCorsOrigin('https://www.example.com', allowed, HOST)).toBe('https://www.example.com');
  });

  it('uses the request origin when it is the admin panel of this server (same host)', () => {
    expect(resolveUploadCorsOrigin('https://api.example.com', allowed, HOST)).toBe('https://api.example.com');
    expect(resolveUploadCorsOrigin('http://localhost:1337', [], 'localhost:1337')).toBe('http://localhost:1337');
  });

  it('falls back to the first listed origin for an unknown or missing origin', () => {
    expect(resolveUploadCorsOrigin('https://evil.example', allowed, HOST)).toBe('https://app.example.com');
    expect(resolveUploadCorsOrigin(undefined, allowed, HOST)).toBe('https://app.example.com');
    expect(resolveUploadCorsOrigin('null', allowed, HOST)).toBe('https://app.example.com');
  });

  it('returns null when there is nothing to fall back to — never a wildcard', () => {
    expect(resolveUploadCorsOrigin('https://app.example.com', [], HOST)).toBeNull();
    expect(resolveUploadCorsOrigin(undefined, [])).toBeNull();
  });
});
