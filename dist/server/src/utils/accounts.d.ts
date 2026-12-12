import type { Config, MuxAccountConfig } from './config';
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
export declare const DEFAULT_ACCOUNT = "DEFAULT";
export declare const ACCOUNT_KEY_PATTERN: RegExp;
export interface MuxAccount extends MuxAccountConfig {
    key: string;
}
export declare class AccountNotConfiguredError extends Error {
    readonly code = "mux_account_not_configured";
    readonly account: string | null;
    constructor(account: unknown);
}
export declare const isValidAccountKey: (key: unknown) => key is string;
/**
 * The credentials of one account. `undefined`, `null` and `"DEFAULT"` → the legacy fields.
 * Another key: `resolveAccount(key)` first (when configured), then `accounts[key]`; an invalid key,
 * an unknown key or an entry without token id + secret → AccountNotConfiguredError.
 */
export declare const getAccount: (key?: string | null, config?: Config) => Promise<MuxAccount>;
/** The account of an asset row: its `mux_account`, else DEFAULT. */
export declare const accountOfAsset: (row: unknown) => string;
/** True when the host's mux-asset content type has a `mux_account` attribute (the plugin's own schema has none). */
export declare const hasAccountAttribute: () => boolean;
/**
 * Query Engine filter limiting asset rows to one account.
 * - host without the attribute: DEFAULT → no restriction (every row is DEFAULT, as in v3.5.1);
 *   any other account → `null` = matches no row.
 * - host with the attribute: DEFAULT → `mux_account` null or "DEFAULT"; another account → only its rows.
 */
export declare const accountFilter: (account: string) => Record<string, unknown> | null;
/**
 * The data to store on a new asset row for an account: the key of a non-DEFAULT account, and only when
 * the host's type has the attribute. DEFAULT rows stay without a key (exactly like v3.5.1 rows).
 */
export declare const accountRowData: (account: string) => {
    mux_account?: string;
};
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
export declare const webhookSecretsByAccount: (config: Config) => WebhookSecretEntry[];
/** Config validator part for `accounts` / `resolveAccount`. Messages name keys and fields, never values. */
export declare const validateAccountsConfig: (config: Pick<Config, 'accounts' | 'resolveAccount'>) => void;
