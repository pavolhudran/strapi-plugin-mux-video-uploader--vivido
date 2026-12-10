type ForEachRateLimitCallback<T> = (item: T, index: number, array: Array<T>) => unknown | Promise<unknown>;
interface ForEachRateLimitOptions<T> {
    /** Items per batch (default 1) */
    count?: number;
    /** Pause between batches in ms (default 1000) */
    interval?: number;
    /** Called for every item whose callback threw or rejected */
    onError?: (error: unknown, item: T, index: number) => void;
    /** Replaceable for tests */
    sleep?: (ms: number) => Promise<void>;
}
interface ForEachRateLimitResult {
    processed: number;
    failed: number;
}
declare const forEachRateLimit: <T>(array: Array<T>, fn: ForEachRateLimitCallback<T>, options?: ForEachRateLimitOptions<T>) => Promise<ForEachRateLimitResult>;
export { forEachRateLimit };
export type { ForEachRateLimitOptions, ForEachRateLimitResult };
