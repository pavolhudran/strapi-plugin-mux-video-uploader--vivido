import { describe, expect, it } from 'vitest';

import config from './index';

const LEGACY = { accessTokenId: 'tok-default', secretKey: 'sec-default' };

describe('plugin config (v3.6.0)', () => {
  it('defaults: no further accounts, no resolver — the single-account config of v3.5.1', () => {
    expect(config.default.accounts).toEqual({});
    expect(config.default.resolveAccount).toBeUndefined();
  });

  it('the legacy config validates as before', () => {
    expect(() => config.validator({ ...LEGACY })).not.toThrow();
    expect(() => config.validator({ secretKey: 'x' })).toThrow(/accessTokenId/);
  });

  it('every further account needs token id + secret; the error names fields, never values', () => {
    expect(() =>
      config.validator({ ...LEGACY, accounts: { ERGOBODY: { accessTokenId: 'tok-ergo', secretKey: 'sec-ergo' } } })
    ).not.toThrow();

    let message = '';
    try {
      config.validator({ ...LEGACY, accounts: { ERGOBODY: { accessTokenId: 'tok-ergo' } as any } });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/accounts\.ERGOBODY: secretKey/);
    expect(message).not.toContain('tok-ergo');
    expect(message).not.toContain('sec-default');
  });
});
