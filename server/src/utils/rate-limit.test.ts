import { describe, expect, it, vi } from 'vitest';
import { forEachRateLimit } from './rate-limit';

describe('forEachRateLimit', () => {
  it('resolves only after every async callback has finished', async () => {
    const done: number[] = [];
    const sleep = vi.fn().mockResolvedValue(undefined);

    const result = await forEachRateLimit(
      [1, 2, 3],
      async (item) => {
        await Promise.resolve();
        done.push(item);
      },
      { count: 2, sleep }
    );

    expect(done).toEqual([1, 2, 3]);
    expect(result).toEqual({ processed: 3, failed: 0 });
  });

  it('runs batches of `count` and pauses between them, not after the last', async () => {
    const events: string[] = [];
    const sleep = vi.fn(async (ms: number) => {
      events.push(`sleep:${ms}`);
    });

    await forEachRateLimit(
      ['a', 'b', 'c', 'd', 'e'],
      async (item) => {
        events.push(item);
      },
      { count: 2, interval: 250, sleep }
    );

    expect(events).toEqual(['a', 'b', 'sleep:250', 'c', 'd', 'sleep:250', 'e']);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a failing item and reports it', async () => {
    const onError = vi.fn();
    const result = await forEachRateLimit(
      [1, 2, 3],
      async (item) => {
        if (item === 2) throw new Error('boom');
      },
      { count: 5, sleep: vi.fn(), onError }
    );

    expect(result).toEqual({ processed: 2, failed: 1 });
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 2, 1);
  });

  it('handles an empty list and a synchronous throw', async () => {
    await expect(forEachRateLimit([], vi.fn(), { sleep: vi.fn() })).resolves.toEqual({ processed: 0, failed: 0 });
    await expect(
      forEachRateLimit(
        [1],
        () => {
          throw new Error('sync');
        },
        { sleep: vi.fn() }
      )
    ).resolves.toEqual({ processed: 0, failed: 1 });
  });
});
