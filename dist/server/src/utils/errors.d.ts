import { errors } from '@strapi/utils';
import type { Context } from 'koa';
import type { ZodError } from 'zod';
export type RequestPart = 'body' | 'params' | 'query';
export declare const toValidationDetails: (part: RequestPart, error?: ZodError) => {
    errors: {
        path: string;
        code: "unrecognized_keys" | "custom" | "invalid_union" | "invalid_union_discriminator" | "invalid_arguments" | "invalid_return_type" | "invalid_string" | "not_multiple_of" | "invalid_literal" | "invalid_type" | "invalid_enum_value" | "invalid_intersection_types" | "invalid_date" | "not_finite" | "too_big" | "too_small";
    }[];
};
export declare const requestValidationError: (part: RequestPart, error?: ZodError) => errors.ValidationError<"Invalid request params" | "Invalid request body" | "Invalid request query", {
    errors: {
        path: string;
        code: "unrecognized_keys" | "custom" | "invalid_union" | "invalid_union_discriminator" | "invalid_arguments" | "invalid_return_type" | "invalid_string" | "not_multiple_of" | "invalid_literal" | "invalid_type" | "invalid_enum_value" | "invalid_intersection_types" | "invalid_date" | "not_finite" | "too_big" | "too_small";
    }[];
}>;
export declare const GENERIC_ERROR_BODY: {
    data: any;
    error: {
        status: number;
        name: string;
        message: string;
    };
};
export declare const withSafeErrors: (name: string, handler: (ctx: Context) => Promise<unknown>) => (ctx: Context) => Promise<unknown>;
export declare const MUX_UPLOAD_FAILED_BODY: {
    data: any;
    error: {
        status: number;
        name: string;
        message: string;
        details: {
            code: string;
        };
    };
};
export declare class MuxUploadError extends Error {
    readonly cause: unknown;
    constructor(cause: unknown);
}
export declare const callMux: <T>(call: () => Promise<T>) => Promise<T>;
export declare const MUX_ACCOUNT_NOT_CONFIGURED_BODY: {
    data: any;
    error: {
        status: number;
        name: string;
        message: string;
        details: {
            code: string;
        };
    };
};
export declare const withUploadErrors: (name: string, handler: (ctx: Context) => Promise<unknown>) => (ctx: Context) => Promise<unknown>;
