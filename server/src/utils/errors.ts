import { errors } from '@strapi/utils';
import type { Context } from 'koa';
import type { ZodError } from 'zod';

import { AccountNotConfiguredError } from './accounts';

export type RequestPart = 'body' | 'params' | 'query';

// Field paths and Zod issue codes only: no messages, no received values, no schema text
export const toValidationDetails = (part: RequestPart, error?: ZodError) => ({
  errors: (error?.issues ?? []).map((issue) => ({
    path: [part, ...issue.path].join('.'),
    code: issue.code,
  })),
});

// Strapi's error middleware answers a ValidationError with 400 and these details
export const requestValidationError = (part: RequestPart, error?: ZodError) =>
  new errors.ValidationError(`Invalid request ${part}`, toValidationDetails(part, error));

export const GENERIC_ERROR_BODY = {
  data: null,
  error: { status: 500, name: 'InternalServerError', message: 'Internal Server Error' },
};

const isClientError = (error: unknown): boolean =>
  error instanceof errors.ApplicationError || (error as { expose?: boolean } | null)?.expose === true;

// Wraps a controller action: client errors (4xx) pass through to Strapi's error middleware,
// anything else is logged on the server and answered with a fixed 500 body.
export const withSafeErrors =
  (name: string, handler: (ctx: Context) => Promise<unknown>) =>
  async (ctx: Context): Promise<unknown> => {
    try {
      return await handler(ctx);
    } catch (error) {
      if (isClientError(error)) throw error;

      strapi.log.error(`[mux-video-uploader] ${name} failed`, error);
      ctx.status = 500;
      ctx.body = GENERIC_ERROR_BODY;
      return undefined;
    }
  };

// --- upload handlers: a failing Mux call answers 502 with a fixed text (same body as vivido2-api #56) ---

export const MUX_UPLOAD_FAILED_BODY = {
  data: null,
  error: {
    status: 502,
    name: 'BadGatewayError',
    message: 'Video upload service unavailable',
    details: { code: 'mux_upload_failed' },
  },
};

// Marks an error thrown by the Mux call itself; the original stays as `cause` for the status in the log
export class MuxUploadError extends Error {
  constructor(readonly cause: unknown) {
    super('Mux upload failed');
    this.name = 'MuxUploadError';
  }
}

// Runs the Mux call of an upload. Strapi's own errors pass unchanged; anything else, even a Mux
// answer that looks like a client error (401, expose), becomes a MuxUploadError — a Mux 401 must
// never reach the caller as 401 (it would look like an expired session).
export const callMux = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (error) {
    if (error instanceof errors.ApplicationError || error instanceof AccountNotConfiguredError) throw error;
    throw new MuxUploadError(error);
  }
};

// The upload's account (v3.6.0, ctx.state.muxAccount) is configured nowhere: nothing was stored, nothing sent to Mux
export const MUX_ACCOUNT_NOT_CONFIGURED_BODY = {
  data: null,
  error: {
    status: 503,
    name: 'ServiceUnavailableError',
    message: 'Video upload service unavailable',
    details: { code: 'mux_account_not_configured' },
  },
};

// withSafeErrors plus: a MuxUploadError answers 502 mux_upload_failed, logged without the Mux text;
// an unknown account answers 503 mux_account_not_configured
export const withUploadErrors = (name: string, handler: (ctx: Context) => Promise<unknown>) =>
  withSafeErrors(name, async (ctx: Context) => {
    try {
      return await handler(ctx);
    } catch (error) {
      if (error instanceof AccountNotConfiguredError) {
        strapi.log.error(
          `[mux-video-uploader] ${name}: account ${error.account ?? '(invalid)'} is not configured — answering 503`
        );
        ctx.status = 503;
        ctx.body = MUX_ACCOUNT_NOT_CONFIGURED_BODY;
        return undefined;
      }
      if (!(error instanceof MuxUploadError)) throw error;

      const cause = error.cause as { name?: string; status?: unknown; statusCode?: unknown } | null;
      const status = cause?.status ?? cause?.statusCode ?? 'none';
      strapi.log.warn(
        `[mux-video-uploader] ${name} failed (${cause?.name ?? 'Error'}, upstream status ${status}) — answering 502`
      );
      ctx.status = 502;
      ctx.body = MUX_UPLOAD_FAILED_BODY;
      return undefined;
    }
  });
