import { getConfig } from './config';
import type { Config, MuxAccountConfig } from './config';
import { parseSigningSecrets } from './webhook-signature';
import { ASSET_MODEL } from './types';

/**
 * Several Mux accounts (v3.6.0).
 *
 * Every Mux call is made with the credentials of one account, named by a key:
 * - `DEFAULT` — the legacy single-account fields of the plugin config (`accessTokenId`, `secretKey`,
 *   `playbackSigningId`, `playbackSigningSecret`, `webhookSigningSecret`). Without any other
 *   configuration the plugin behaves exactly like v3.5.1.
 * - any other key — `config.accounts[KEY]` (static map) or, asked first, the optional async
 *   `config.resolveAccount(key)` hook (for accounts the host keeps elsewhere, e.g. `creator:<id>`).
 *
 * An asset row carries its key in `mux_account` when the host's mux-asset type has that attribute;
 * a row without a key belongs to DEFAULT.
 *
 * Credentials never appear in an error message or a log line written here.
 */

export const DEFAULT_ACCOUNT = 'DEFAULT';

// Platform accounts in upper case; creator-owned accounts (later) as creator:<profile documentId>
export const ACCOUNT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$|^creator:[a-z0-9]{1,64}$/;

export interface MuxAccount extends MuxAccountConfig {
  key: string;
}

export class AccountNotConfiguredError extends Error {
  readonly code = 'mux_account_not_configured';

  // The key is not a secret, but it may come from a request: only a valid key is kept
  readonly account: string | null;

  constructor(account: unknown) {
    super('Mux account not configured');
    this.name = 'AccountNotConfiguredError';
    this.account = isValidAccountKey(account) ? account : null;
  }
}

export const isValidAccountKey = (key: unknown): key is string =>
  typeof key === 'string' && ACCOUNT_KEY_PATTERN.test(key);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isUsable = (entry: unknown): entry is MuxAccountConfig =>
  isPlainObject(entry) &&
  typeof entry.accessTokenId === 'string' &&
  entry.accessTokenId !== '' &&
  typeof entry.secretKey === 'string' &&
  entry.secretKey !== '';

const pickCredentials = (entry: MuxAccountConfig): MuxAccountConfig => ({
  accessTokenId: entry.accessTokenId,
  secretKey: entry.secretKey,
  playbackSigningId: entry.playbackSigningId,
  playbackSigningSecret: entry.playbackSigningSecret,
  webhookSigningSecret: entry.webhookSigningSecret,
});

const legacyAccount = (config: Config): MuxAccount => ({
  key: DEFAULT_ACCOUNT,
  accessTokenId: config.accessTokenId ?? '',
  secretKey: config.secretKey ?? '',
  playbackSigningId: config.playbackSigningId,
  playbackSigningSecret: config.playbackSigningSecret,
  webhookSigningSecret: config.webhookSigningSecret,
});

const normaliseKey = (key: unknown): unknown =>
  key === undefined || key === null || key === '' ? DEFAULT_ACCOUNT : key;

/**
 * The credentials of one account. `undefined`, `null` and `"DEFAULT"` → the legacy fields.
 * Another key: `resolveAccount(key)` first (when configured), then `accounts[key]`; an invalid key,
 * an unknown key or an entry without token id + secret → AccountNotConfiguredError.
 */
export const getAccount = async (key?: string | null, config?: Config): Promise<MuxAccount> => {
  const wanted = normaliseKey(key);
  if (!isValidAccountKey(wanted)) throw new AccountNotConfiguredError(wanted);

  const current = config ?? (await getConfig());

  if (wanted === DEFAULT_ACCOUNT) return legacyAccount(current);

  if (typeof current.resolveAccount === 'function') {
    const resolved = await current.resolveAccount(wanted);
    if (resolved !== null && resolved !== undefined) {
      if (!isUsable(resolved)) throw new AccountNotConfiguredError(wanted);
      return { key: wanted, ...pickCredentials(resolved) };
    }
  }

  const entry = isPlainObject(current.accounts) ? current.accounts[wanted] : undefined;
  if (!isUsable(entry)) throw new AccountNotConfiguredError(wanted);

  return { key: wanted, ...pickCredentials(entry) };
};

/** The account of an asset row: its `mux_account`, else DEFAULT. */
export const accountOfAsset = (row: unknown): string => {
  const value = isPlainObject(row) ? row.mux_account : undefined;
  return typeof value === 'string' && value !== '' ? value : DEFAULT_ACCOUNT;
};

/** True when the host's mux-asset content type has a `mux_account` attribute (the plugin's own schema has none). */
export const hasAccountAttribute = (): boolean => {
  try {
    const attributes = (strapi as any).contentType?.(ASSET_MODEL)?.attributes;
    return Boolean(attributes && attributes.mux_account);
  } catch {
    return false;
  }
};

/**
 * Query Engine filter limiting asset rows to one account.
 * - host without the attribute: DEFAULT → no restriction (every row is DEFAULT, as in v3.5.1);
 *   any other account → `null` = matches no row.
 * - host with the attribute: DEFAULT → `mux_account` null or "DEFAULT"; another account → only its rows.
 */
export const accountFilter = (account: string): Record<string, unknown> | null => {
  if (!hasAccountAttribute()) return account === DEFAULT_ACCOUNT ? {} : null;
  if (account === DEFAULT_ACCOUNT) {
    return { $or: [{ mux_account: { $null: true } }, { mux_account: { $eq: DEFAULT_ACCOUNT } }] };
  }
  return { mux_account: { $eq: account } };
};

/**
 * The data to store on a new asset row for an account: the key of a non-DEFAULT account, and only when
 * the host's type has the attribute. DEFAULT rows stay without a key (exactly like v3.5.1 rows).
 */
export const accountRowData = (account: string): { mux_account?: string } =>
  account !== DEFAULT_ACCOUNT && hasAccountAttribute() ? { mux_account: account } : {};

export interface WebhookSecretEntry {
  secret: string;
  account: string;
}

/**
 * Every webhook secret the plugin knows statically, with the account it belongs to: the secrets of
 * `accounts[KEY].webhookSigningSecret` first, then the legacy `webhookSigningSecret` list (DEFAULT).
 * A secret listed twice keeps its first owner, so a host that still has an account's secret in the
 * legacy list processes that account's events as that account. Accounts behind `resolveAccount` are
 * reachable only through their own webhook path.
 */
export const webhookSecretsByAccount = (config: Config): WebhookSecretEntry[] => {
  const entries: WebhookSecretEntry[] = [];
  const seen = new Set<string>();
  const add = (secret: string, account: string) => {
    if (seen.has(secret)) return;
    seen.add(secret);
    entries.push({ secret, account });
  };

  if (isPlainObject(config.accounts)) {
    for (const [key, entry] of Object.entries(config.accounts)) {
      if (!isValidAccountKey(key) || key === DEFAULT_ACCOUNT || !isPlainObject(entry)) continue;
      for (const secret of parseSigningSecrets(entry.webhookSigningSecret)) add(secret, key);
    }
  }
  for (const secret of parseSigningSecrets(config.webhookSigningSecret)) add(secret, DEFAULT_ACCOUNT);

  return entries;
};

/** Config validator part for `accounts` / `resolveAccount`. Messages name keys and fields, never values. */
export const validateAccountsConfig = (config: Pick<Config, 'accounts' | 'resolveAccount'>): void => {
  if (
    config.resolveAccount !== undefined &&
    config.resolveAccount !== null &&
    typeof config.resolveAccount !== 'function'
  ) {
    throw new Error('mux-video-uploader: resolveAccount must be an async function (key) => credentials | null');
  }

  if (config.accounts === undefined || config.accounts === null) return;
  if (!isPlainObject(config.accounts)) {
    throw new Error('mux-video-uploader: accounts must be an object { KEY: { accessTokenId, secretKey, … } }');
  }

  const problems: string[] = [];
  for (const [key, entry] of Object.entries(config.accounts)) {
    if (key === DEFAULT_ACCOUNT) {
      problems.push('accounts.DEFAULT (DEFAULT is configured by the top-level fields)');
      continue;
    }
    if (!isValidAccountKey(key)) {
      problems.push(`accounts key "${String(key).slice(0, 80)}" (expected ${ACCOUNT_KEY_PATTERN})`);
      continue;
    }
    if (!isPlainObject(entry)) {
      problems.push(`accounts.${key} (not an object)`);
      continue;
    }
    const missing = (['accessTokenId', 'secretKey'] as const).filter(
      (field) => typeof entry[field] !== 'string' || entry[field] === ''
    );
    if (missing.length > 0) problems.push(`accounts.${key}: ${missing.join(', ')}`);
  }

  if (problems.length > 0) {
    throw new Error(`mux-video-uploader: invalid accounts config — ${problems.join('; ')}`);
  }
};
