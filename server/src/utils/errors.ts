import { errors } from '@strapi/utils';
import type { Context } from 'koa';
import type { ZodError } from 'zod';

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
