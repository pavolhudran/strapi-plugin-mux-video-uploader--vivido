import { Context } from 'koa';
import * as Zod from 'zod';
import { requestValidationError } from './errors';

interface ParsedRequest<
  BodySchema extends Zod.Schema,
  ParamsSchema extends Zod.Schema,
  QuerySchema extends Zod.Schema,
> {
  body?: Zod.infer<BodySchema>;
  params?: Zod.infer<ParamsSchema>;
  query?: Zod.infer<QuerySchema>;
}

export function parseRequest<BS extends Zod.Schema, PS extends Zod.Schema, QS extends Zod.Schema>(
  ctx: Context,
  bodySchema: BS,
  paramsSchema: PS,
  querySchema: QS
): ParsedRequest<BS, PS, QS> {
  let bodyObject;

  try {
    const requestBody = ctx.request.body;
    bodyObject = requestBody && typeof requestBody === 'object' ? requestBody : JSON.parse(requestBody);
  } catch (error) {
    throw requestValidationError('body');
  }

  const body = bodySchema?.safeParse(bodyObject);
  const params = paramsSchema?.safeParse(ctx.params);
  const query = querySchema?.safeParse(ctx.query);

  if (body && !body.success) throw requestValidationError('body', body.error);
  if (params && !params.success) throw requestValidationError('params', params.error);
  if (query && !query.success) throw requestValidationError('query', query.error);

  return {
    body: body?.data,
    params: params?.data,
    query: query?.data,
  };
}
