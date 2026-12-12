import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  computeSignature,
  parseSignatureHeader,
  parseSigningSecrets,
  toRawBodyString,
  verifyMuxWebhookSignature,
} from './webhook-signature';

const SECRET = 'secret-default';
const OTHER_SECRET = 'secret-ergobody';
const NOW = 1_800_000_000;
const BODY = '{"type":"video.asset.ready","data":{"id":"abc"}}';

const sign = (secret: string, timestamp: number, body: string) =>
  crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

const header = (secret: string, timestamp = NOW, body = BODY) => `t=${timestamp},v1=${sign(secret, timestamp, body)}`;

describe('parseSigningSecrets', () => {
  it('splits a comma list and drops blanks', () => {
    expect(parseSigningSecrets(' a , b ,,')).toEqual(['a', 'b']);
  });

  it('returns an empty list for a missing value', () => {
    expect(parseSigningSecrets(undefined)).toEqual([]);
    expect(parseSigningSecrets('')).toEqual([]);
  });
});

describe('parseSignatureHeader', () => {
  it('reads t and v1', () => {
    const parsed = parseSignatureHeader(`t=${NOW},v1=${'a'.repeat(64)}`);
    expect(parsed).toEqual({ timestamp: NOW, signatures: ['a'.repeat(64)] });
  });

  it('rejects a header without a timestamp, without v1, or with a non-hex signature', () => {
    expect(parseSignatureHeader(`v1=${'a'.repeat(64)}`)).toBeNull();
    expect(parseSignatureHeader(`t=${NOW}`)).toBeNull();
    expect(parseSignatureHeader(`t=${NOW},v1=zzzz`)).toBeNull();
    expect(parseSignatureHeader('')).toBeNull();
    expect(parseSignatureHeader(undefined)).toBeNull();
  });

  it('rejects several header values', () => {
    expect(parseSignatureHeader([`t=${NOW},v1=${'a'.repeat(64)}`, 'x'])).toBeNull();
  });
});

describe('toRawBodyString', () => {
  it('accepts a string or a Buffer and nothing else', () => {
    expect(toRawBodyString('abc')).toBe('abc');
    expect(toRawBodyString(Buffer.from('abc'))).toBe('abc');
    expect(toRawBodyString({ a: 1 })).toBeNull();
    expect(toRawBodyString(undefined)).toBeNull();
  });
});

describe('verifyMuxWebhookSignature', () => {
  it('matches the documented scheme', () => {
    expect(computeSignature(SECRET, NOW, BODY)).toBe(sign(SECRET, NOW, BODY));
  });

  it('accepts a valid signature', () => {
    expect(
      verifyMuxWebhookSignature({ rawBody: BODY, header: header(SECRET), secrets: [SECRET], nowSeconds: NOW })
    ).toEqual({ valid: true, matchedIndex: 0 });
  });

  it('accepts a signature made with any configured secret', () => {
    expect(
      verifyMuxWebhookSignature({
        rawBody: BODY,
        header: header(OTHER_SECRET),
        secrets: [SECRET, OTHER_SECRET],
        nowSeconds: NOW,
      })
    ).toEqual({ valid: true, matchedIndex: 1 });
  });

  it('returns { valid: true, matchedIndex } — the index of the secret that matched (v3.6.0)', () => {
    const secrets = ['one', 'two', 'three'];
    for (const [index, secret] of secrets.entries()) {
      expect(verifyMuxWebhookSignature({ rawBody: BODY, header: header(secret), secrets, nowSeconds: NOW })).toEqual({
        valid: true,
        matchedIndex: index,
      });
    }
    // Several v1 values (Mux sends one per active secret while rotating): the first matching secret wins
    const both = `t=${NOW},v1=${sign('three', NOW, BODY)},v1=${sign('two', NOW, BODY)}`;
    expect(verifyMuxWebhookSignature({ rawBody: BODY, header: both, secrets, nowSeconds: NOW })).toEqual({
      valid: true,
      matchedIndex: 1,
    });
  });

  it('rejects a signature made with an unknown secret', () => {
    expect(
      verifyMuxWebhookSignature({ rawBody: BODY, header: header('nope'), secrets: [SECRET], nowSeconds: NOW })
    ).toEqual({ valid: false, reason: 'signature_mismatch' });
  });

  it('rejects a changed body', () => {
    expect(
      verifyMuxWebhookSignature({
        rawBody: BODY.replace('abc', 'abd'),
        header: header(SECRET),
        secrets: [SECRET],
        nowSeconds: NOW,
      })
    ).toEqual({ valid: false, reason: 'signature_mismatch' });
  });

  it('rejects a timestamp outside the 5 minute tolerance, in both directions', () => {
    for (const timestamp of [NOW - 301, NOW + 301]) {
      expect(
        verifyMuxWebhookSignature({
          rawBody: BODY,
          header: header(SECRET, timestamp),
          secrets: [SECRET],
          nowSeconds: NOW,
        })
      ).toEqual({ valid: false, reason: 'timestamp_out_of_tolerance' });
    }
  });

  it('accepts a timestamp at the edge of the tolerance', () => {
    expect(
      verifyMuxWebhookSignature({
        rawBody: BODY,
        header: header(SECRET, NOW - 300),
        secrets: [SECRET],
        nowSeconds: NOW,
      })
    ).toEqual({ valid: true, matchedIndex: 0 });
  });

  it('reports why a request cannot be checked', () => {
    const base = { rawBody: BODY, header: header(SECRET), secrets: [SECRET], nowSeconds: NOW };
    expect(verifyMuxWebhookSignature({ ...base, secrets: [] })).toEqual({ valid: false, reason: 'missing_secret' });
    expect(verifyMuxWebhookSignature({ ...base, header: undefined })).toEqual({
      valid: false,
      reason: 'missing_header',
    });
    expect(verifyMuxWebhookSignature({ ...base, header: 'garbage' })).toEqual({
      valid: false,
      reason: 'malformed_header',
    });
    expect(verifyMuxWebhookSignature({ ...base, rawBody: null })).toEqual({
      valid: false,
      reason: 'missing_raw_body',
    });
  });
});
