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

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Runs `fn` over `array` in batches of `count`, waits for each batch to settle, then pauses
// `interval` ms before the next one. One failing item never stops the run.
const forEachRateLimit = async <T>(
  array: Array<T>,
  fn: ForEachRateLimitCallback<T>,
  options: ForEachRateLimitOptions<T> = {}
): Promise<ForEachRateLimitResult> => {
  const count = Math.max(1, Math.floor(options.count ?? 1));
  const interval = Math.max(0, options.interval ?? 1000);
  const sleep = options.sleep ?? defaultSleep;
  const result: ForEachRateLimitResult = { processed: 0, failed: 0 };

  for (let start = 0; start < array.length; start += count) {
    const batch = array.slice(start, start + count);
    const settled = await Promise.allSettled(
      batch.map((item, offset) => Promise.resolve().then(() => fn(item, start + offset, array)))
    );

    settled.forEach((outcome, offset) => {
      if (outcome.status === 'fulfilled') {
        result.processed += 1;
      } else {
        result.failed += 1;
        options.onError?.(outcome.reason, batch[offset], start + offset);
      }
    });

    if (start + count < array.length) {
      await sleep(interval);
    }
  }

  return result;
};

export { forEachRateLimit };
export type { ForEachRateLimitOptions, ForEachRateLimitResult };
