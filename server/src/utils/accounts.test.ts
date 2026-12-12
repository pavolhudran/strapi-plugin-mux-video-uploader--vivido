import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getConfig: vi.fn() }));
vi.mock('./config', () => ({ getConfig: mocks.getConfig }));

import {
  AccountNotConfiguredError,
  DEFAULT_ACCOUNT,
  accountFilter,
  accountOfAsset,
  getAccount,
  hasAccountAttribute,
  isValidAccountKey,
  validateAccountsConfig,
  webhookSecretsByAccount,
} from './accounts';

const LEGACY = {
  accessTokenId: 'tok-default',
  secretKey: 'sec-default',
  playbackSigningId: 'sig-default',
  playbackSigningSecret: 'sigsec-default',
  webhookSigningSecret: 'wh-default',
};

const ERGOBODY = {
  accessTokenId: 'tok-ergo',
  secretKey: 'sec-ergo',
  playbackSigningId: 'sig-ergo',
  playbackSigningSecret: 'sigsec-ergo',
  webhookSigningSecret: 'wh-ergo',
};

describe('account registry (v3.6.0)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getConfig.mockResolvedValue({ ...LEGACY });
    vi.stubGlobal('strapi', { contentType: () => ({ attributes: {} }) });
  });

  it('getAccount(undefined | null | "DEFAULT") → the legacy single-account config', async () => {
    for (const key of [undefined, null, 'DEFAULT']) {
      const account = await getAccount(key);
      expect(account).toEqual({ key: 'DEFAULT', ...LEGACY });
    }
  });

  it('getAccount("DEFAULT") ignores a resolveAccount hook and an accounts map (DEFAULT is always the legacy fields)', async () => {
    const resolveAccount = vi.fn();
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY }, resolveAccount });
    expect((await getAccount('DEFAULT')).accessTokenId).toBe('tok-default');
    expect(resolveAccount).not.toHaveBeenCalled();
  });

  it('getAccount("ERGOBODY") → config.accounts.ERGOBODY', async () => {
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY } });
    expect(await getAccount('ERGOBODY')).toEqual({ key: 'ERGOBODY', ...ERGOBODY });
  });

  it('config.resolveAccount(key) (async) is asked first; null → static map; neither → AccountNotConfiguredError', async () => {
    const creator = { accessTokenId: 'tok-c', secretKey: 'sec-c' };
    const resolveAccount = vi.fn(async (key: string) => (key === 'creator:abc123' ? creator : null));
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY }, resolveAccount });

    expect(await getAccount('creator:abc123')).toEqual({ key: 'creator:abc123', ...creator });
    expect(resolveAccount).toHaveBeenCalledWith('creator:abc123');

    expect((await getAccount('ERGOBODY')).accessTokenId).toBe('tok-ergo');
    expect(resolveAccount).toHaveBeenCalledWith('ERGOBODY');

    await expect(getAccount('NOPE')).rejects.toBeInstanceOf(AccountNotConfiguredError);
  });

  it('resolveAccount wins over the static map for the same key', async () => {
    const resolveAccount = vi.fn(async () => ({ accessTokenId: 'tok-dyn', secretKey: 'sec-dyn' }));
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY }, resolveAccount });
    expect((await getAccount('ERGOBODY')).accessTokenId).toBe('tok-dyn');
  });

  it('an entry without token id or secret is not usable → AccountNotConfiguredError', async () => {
    mocks.getConfig.mockResolvedValue({
      ...LEGACY,
      resolveAccount: async () => ({ accessTokenId: 'only-id' }),
    });
    await expect(getAccount('creator:abc')).rejects.toBeInstanceOf(AccountNotConfiguredError);
  });

  it('account keys must match /^[A-Z][A-Z0-9_]{0,31}$|^creator:[a-z0-9]{1,64}$/ — anything else → AccountNotConfiguredError', async () => {
    const resolveAccount = vi.fn(async () => ({ accessTokenId: 'x', secretKey: 'y' }));
    mocks.getConfig.mockResolvedValue({ ...LEGACY, resolveAccount });

    for (const bad of [
      'ergobody',
      '1ABC',
      'A'.repeat(33),
      'creator:',
      'creator:ABC',
      `creator:${'a'.repeat(65)}`,
      '../x',
      'A-B',
      42,
    ]) {
      expect(isValidAccountKey(bad)).toBe(false);
      await expect(getAccount(bad as any)).rejects.toBeInstanceOf(AccountNotConfiguredError);
    }
    expect(resolveAccount).not.toHaveBeenCalled();
    // An empty key is not a key, but like a missing one it means DEFAULT
    expect(isValidAccountKey('')).toBe(false);
    expect((await getAccount('')).key).toBe('DEFAULT');

    for (const good of [
      'DEFAULT',
      'ERGOBODY',
      'A',
      'EXCELLENT_COACH2',
      'A'.repeat(32),
      'creator:abc123',
      `creator:${'a'.repeat(64)}`,
    ]) {
      expect(isValidAccountKey(good)).toBe(true);
    }
  });

  it('errors never carry a credential', async () => {
    mocks.getConfig.mockResolvedValue({ ...LEGACY, accounts: { ERGOBODY } });
    const error = await getAccount('MISSING').catch((e) => e);
    expect(error).toBeInstanceOf(AccountNotConfiguredError);
    expect(error.code).toBe('mux_account_not_configured');
    const text = `${error.message} ${JSON.stringify(error)}`;
    for (const secret of [...Object.values(LEGACY), ...Object.values(ERGOBODY)]) {
      expect(text).not.toContain(secret);
    }
  });

  it('accountOfAsset(row) = row.mux_account ?? "DEFAULT"', () => {
    expect(accountOfAsset({ mux_account: 'ERGOBODY' })).toBe('ERGOBODY');
    expect(accountOfAsset({ mux_account: null })).toBe(DEFAULT_ACCOUNT);
    expect(accountOfAsset({})).toBe(DEFAULT_ACCOUNT);
    expect(accountOfAsset(undefined)).toBe(DEFAULT_ACCOUNT);
    expect(accountOfAsset({ mux_account: '' })).toBe(DEFAULT_ACCOUNT);
  });

  it('hasAccountAttribute follows the host content type', () => {
    expect(hasAccountAttribute()).toBe(false);
    vi.stubGlobal('strapi', { contentType: () => ({ attributes: { mux_account: { type: 'string' } } }) });
    expect(hasAccountAttribute()).toBe(true);
  });

  describe('accountFilter', () => {
    it('without the attribute: DEFAULT matches every row (v3.5.1), another account matches none', () => {
      expect(accountFilter('DEFAULT')).toEqual({});
      expect(accountFilter('ERGOBODY')).toBeNull();
    });

    it('with the attribute: DEFAULT also matches null rows, another account only its own rows', () => {
      vi.stubGlobal('strapi', { contentType: () => ({ attributes: { mux_account: { type: 'string' } } }) });
      expect(accountFilter('DEFAULT')).toEqual({
        $or: [{ mux_account: { $null: true } }, { mux_account: { $eq: 'DEFAULT' } }],
      });
      expect(accountFilter('ERGOBODY')).toEqual({ mux_account: { $eq: 'ERGOBODY' } });
    });
  });

  describe('validateAccountsConfig', () => {
    it('accepts no accounts, an empty map and complete entries', () => {
      expect(() => validateAccountsConfig({})).not.toThrow();
      expect(() => validateAccountsConfig({ accounts: {} })).not.toThrow();
      expect(() => validateAccountsConfig({ accounts: { ERGOBODY }, resolveAccount: async () => null })).not.toThrow();
    });

    it('every entry needs token id + secret; the message names fields, never values', () => {
      let message = '';
      try {
        validateAccountsConfig({ accounts: { ERGOBODY: { accessTokenId: 'tok-ergo' } as any } });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('accounts.ERGOBODY');
      expect(message).toContain('secretKey');
      expect(message).not.toContain('tok-ergo');
    });

    it('refuses invalid keys, a DEFAULT entry, a non-object map and a non-function resolver', () => {
      expect(() => validateAccountsConfig({ accounts: { ergobody: ERGOBODY } as any })).toThrow();
      expect(() => validateAccountsConfig({ accounts: { DEFAULT: ERGOBODY } as any })).toThrow(/DEFAULT/);
      expect(() => validateAccountsConfig({ accounts: [] as any })).toThrow();
      expect(() => validateAccountsConfig({ resolveAccount: 'x' as any })).toThrow();
    });
  });

  describe('webhookSecretsByAccount', () => {
    it('legacy config: every secret of the comma list belongs to DEFAULT (v3.5.1)', () => {
      expect(webhookSecretsByAccount({ webhookSigningSecret: 'a, b' })).toEqual([
        { secret: 'a', account: 'DEFAULT' },
        { secret: 'b', account: 'DEFAULT' },
      ]);
    });

    it('account secrets come first and win over the same secret in the legacy list', () => {
      expect(
        webhookSecretsByAccount({
          webhookSigningSecret: 'wh-default,wh-ergo',
          accounts: { ERGOBODY: { ...ERGOBODY, webhookSigningSecret: 'wh-ergo,wh-ergo-next' } },
        })
      ).toEqual([
        { secret: 'wh-ergo', account: 'ERGOBODY' },
        { secret: 'wh-ergo-next', account: 'ERGOBODY' },
        { secret: 'wh-default', account: 'DEFAULT' },
      ]);
    });
  });
});
