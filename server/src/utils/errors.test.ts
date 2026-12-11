import { errors } from '@strapi/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  GENERIC_ERROR_BODY,
  MuxUploadError,
  callMux,
  requestValidationError,
  toValidationDetails,
  withSafeErrors,
} from './errors';
import { parseRequest } from './parse-json-body';

const schema = z.object({ title: z.string(), signed: z.boolean() });

describe('toValidationDetails', () => {
  it('keeps field path and issue code, nothing else', () => {
    const result = schema.safeParse({ title: 5, signed: 'yes' });
    if (result.success) throw new Error('expected a failure');

    expect(toValidationDetails('body', result.error)).toEqual({
      errors: [
        { path: 'body.title', code: 'invalid_type' },
        { path: 'body.signed', code: 'invalid_type' },
      ],
    });
  });

  it('works without a Zod error', () => {
    expect(toValidationDetails('body')).toEqual({ errors: [] });
  });
});

describe('requestValidationError', () => {
  it('is a Strapi ValidationError (answered as 400) without the Zod message', () => {
    const result = schema.safeParse({ title: 5 });
    if (result.success) throw new Error('expected a failure');

    const error = requestValidationError('body', result.error);
    expect(error).toBeInstanceOf(errors.ValidationError);
    expect(error.message).toBe('Invalid request body');
    expect(JSON.stringify(error.details)).not.toContain('Expected');
    expect(JSON.stringify(error.details)).not.toContain('received');
  });
});

describe('parseRequest', () => {
  it('throws the sanitised error for a body that fails the schema', () => {
    const ctx: any = { request: { body: { title: 5 } }, params: {}, query: {} };
    expect(() => parseRequest(ctx, schema, null as any, null as any)).toThrowError(errors.ValidationError);
  });

  it('throws the sanitised error for a body that is not JSON', () => {
    const ctx: any = { request: { body: '{not json' }, params: {}, query: {} };
    expect(() => parseRequest(ctx, schema, null as any, null as any)).toThrowError('Invalid request body');
  });

  it('returns the parsed parts', () => {
    const ctx: any = { request: { body: { title: 't', signed: true } }, params: {}, query: {} };
    expect(parseRequest(ctx, schema, null as any, null as any).body).toEqual({ title: 't', signed: true });
  });
});

describe('withSafeErrors', () => {
  let log: { error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    log = { error: vi.fn() };
    vi.stubGlobal('strapi', { log });
  });

  it('returns the handler result', async () => {
    const ctx: any = { status: 200 };
    await expect(withSafeErrors('find', async () => ({ ok: true }))(ctx)).resolves.toEqual({ ok: true });
  });

  it('lets client errors through to the Strapi error middleware', async () => {
    const failure = new errors.ValidationError('Invalid request body');
    const handler = withSafeErrors('create', async () => {
      throw failure;
    });
    await expect(handler({ status: 200 } as any)).rejects.toBe(failure);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('answers a fixed 500 body for anything else and logs on the server', async () => {
    const ctx: any = { status: 200, body: undefined };
    const handler = withSafeErrors('find', async () => {
      throw new Error('relation "muxassets" does not exist');
    });

    await handler(ctx);

    expect(ctx.status).toBe(500);
    expect(ctx.body).toEqual(GENERIC_ERROR_BODY);
    expect(JSON.stringify(ctx.body)).not.toContain('muxassets');
    expect(log.error).toHaveBeenCalled();
  });
});

describe('callMux', () => {
  it('returns the result of the Mux call', async () => {
    await expect(callMux(async () => 'ok')).resolves.toBe('ok');
  });

  it("passes Strapi's own errors unchanged", async () => {
    const failure = new errors.ValidationError('bad');
    await expect(
      callMux(async () => {
        throw failure;
      })
    ).rejects.toBe(failure);
  });

  it('turns anything else into a MuxUploadError that keeps the original as cause', async () => {
    const original = Object.assign(new Error('Unauthorized'), { status: 401, expose: true });
    const thrown = await callMux(async () => {
      throw original;
    }).catch((error) => error);

    expect(thrown).toBeInstanceOf(MuxUploadError);
    expect(thrown.cause).toBe(original);
  });
});
