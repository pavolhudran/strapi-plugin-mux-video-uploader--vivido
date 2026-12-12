import crypto from 'node:crypto';

export const DEFAULT_TOLERANCE_SECONDS = 300;

export type WebhookSignatureFailure =
  | 'missing_secret'
  | 'missing_header'
  | 'malformed_header'
  | 'missing_raw_body'
  | 'timestamp_out_of_tolerance'
  | 'signature_mismatch';

// matchedIndex (v3.6.0): index in `secrets` of the first secret that matched — tells which account sent the event
export type WebhookSignatureResult =
  | { valid: true; matchedIndex: number }
  | { valid: false; reason: WebhookSignatureFailure };

export interface VerifyMuxWebhookSignatureInput {
  rawBody: string | null | undefined;
  header: unknown;
  secrets: string[];
  nowSeconds?: number;
  toleranceSeconds?: number;
}

// Each Mux environment signs with its own secret; the config value may be a comma-separated list
export const parseSigningSecrets = (value: unknown): string[] =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((secret) => secret.trim())
        .filter(Boolean)
    : [];

// koa-body exposes the unparsed body as a string; accept a Buffer too
export const toRawBodyString = (raw: unknown): string | null => {
  if (typeof raw === 'string') return raw;
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  return null;
};

// Header format: t=<unix seconds>,v1=<hex hmac>
export const parseSignatureHeader = (header: unknown): { timestamp: number; signatures: string[] } | null => {
  const raw = Array.isArray(header) ? (header.length === 1 ? header[0] : null) : header;
  if (typeof raw !== 'string' || raw === '') return null;

  let timestamp: number | null = null;
  const signatures: string[] = [];

  for (const part of raw.split(',')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();

    if (key === 't' && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (key === 'v1' && /^[a-f0-9]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }

  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
};

export const computeSignature = (secret: string, timestamp: number, rawBody: string): string =>
  crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');

const safeEqualHex = (left: string, right: string): boolean => {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const verifyMuxWebhookSignature = ({
  rawBody,
  header,
  secrets,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
}: VerifyMuxWebhookSignatureInput): WebhookSignatureResult => {
  if (secrets.length === 0) return { valid: false, reason: 'missing_secret' };
  if (header === undefined || header === null || header === '') return { valid: false, reason: 'missing_header' };

  const parsed = parseSignatureHeader(header);
  if (!parsed) return { valid: false, reason: 'malformed_header' };

  if (typeof rawBody !== 'string' || rawBody === '') return { valid: false, reason: 'missing_raw_body' };

  if (Math.abs(nowSeconds - parsed.timestamp) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_tolerance' };
  }

  // No early exit: every secret/signature pair is compared so timing does not reveal which one matched
  let matchedIndex = -1;
  secrets.forEach((secret, index) => {
    const expected = computeSignature(secret, parsed.timestamp, rawBody);
    for (const signature of parsed.signatures) {
      if (safeEqualHex(expected, signature) && matchedIndex === -1) matchedIndex = index;
    }
  });

  return matchedIndex >= 0 ? { valid: true, matchedIndex } : { valid: false, reason: 'signature_mismatch' };
};
