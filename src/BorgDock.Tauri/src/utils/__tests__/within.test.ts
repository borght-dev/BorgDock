import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { within } from '../within';

describe('within', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the answer of work that ends in time, and leaves no timer behind', async () => {
    await expect(within(100, Promise.resolve('ok'), () => new Error('late'))).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('passes on the error of work that fails in time', async () => {
    const failed = Promise.reject(new Error('broken'));
    await expect(within(100, failed, () => new Error('late'))).rejects.toThrow('broken');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on work that never ends', async () => {
    const answer = within(100, new Promise(() => {}), () => new Error('late')).catch((e) => e);
    await vi.advanceTimersByTimeAsync(99);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toEqual(new Error('late'));
  });
});
