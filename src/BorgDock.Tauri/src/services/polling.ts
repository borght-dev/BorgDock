import { within } from '@/utils/within';

/** While hidden, only every Nth scheduled cycle actually runs. */
export const HIDDEN_CYCLE_DIVISOR = 4;
/** A poll still running after this long is given up, so the next one can start. */
export const POLL_LIMIT_MS = 5 * 60_000;
/**
 * A refresh joins the poll that is running, unless that one has been at it
 * this long: then it takes its place. GitHub polls took 70 s at most in 99 of
 * 100 cycles (1,299 cycles, December 2026).
 */
export const STALLED_POLL_MS = 90_000;

/** The error of a poll that was given up on. */
export class PollTimeoutError extends Error {
  constructor() {
    super('The poll did not finish and was given up');
    this.name = 'PollTimeoutError';
  }
}

export class PollingManager<T> {
  private readonly pollFn: (signal: AbortSignal) => Promise<T>;
  private readonly baseIntervalMs: number;
  private timerId: ReturnType<typeof setTimeout> | null = null;
  private _isPolling = false;
  private inFlight: Promise<void> | null = null;
  private pollStartedAt = 0;
  /** Ends the running poll with a `PollTimeoutError`; what it still answers is ignored. */
  private giveUp: (() => void) | null = null;
  private generation = 0;
  private _stopped = false;
  private _hidden = false;
  private _hiddenSkips = 0;
  private _lastPollTime: Date | null = null;
  private _error: Error | null = null;
  private _onResult: ((result: T) => void) | null = null;
  private _onError: ((error: Error) => void) | null = null;
  private _isRateLimitLow: () => boolean = () => false;

  constructor(
    pollFn: (signal: AbortSignal) => Promise<T>,
    intervalMs: number,
    private readonly canPollInBackground?: () => Promise<boolean>,
  ) {
    this.pollFn = pollFn;
    this.baseIntervalMs = intervalMs;
  }

  get isPolling(): boolean {
    return this._isPolling;
  }

  get lastPollTime(): Date | null {
    return this._lastPollTime;
  }

  get error(): Error | null {
    return this._error;
  }

  /** True while the consumer has told us nobody is looking (window hidden, flyout closed). */
  get isHidden(): boolean {
    return this._hidden;
  }

  /**
   * Visibility gate. While hidden, only every {@link HIDDEN_CYCLE_DIVISOR}th
   * scheduled cycle runs (notifications keep flowing at ÷4 cadence). On reveal,
   * poll immediately if the last successful poll is older than the interval.
   * `pollNow()` is never gated.
   */
  setHidden(hidden: boolean): void {
    if (this._hidden === hidden) return;
    this._hidden = hidden;
    this._hiddenSkips = 0;
    if (hidden || this._stopped || this.timerId === null || this._isPolling) return;

    const last = this._lastPollTime?.getTime() ?? 0;
    if (Date.now() - last < this.baseIntervalMs) return;

    clearTimeout(this.timerId);
    this.timerId = null;
    this.scheduleNext(0);
  }

  set onResult(callback: ((result: T) => void) | null) {
    this._onResult = callback;
  }

  set onError(callback: ((error: Error) => void) | null) {
    this._onError = callback;
  }

  /**
   * Provide a function that checks if rate limit is low.
   * When low, polling interval doubles automatically.
   */
  set rateLimitChecker(checker: () => boolean) {
    this._isRateLimitLow = checker;
  }

  start(): void {
    this._stopped = false;
    if (this.timerId !== null) return;
    this.scheduleNext(0);
  }

  /** Start polling but wait a full interval before the first poll. */
  startDeferred(): void {
    this._stopped = false;
    if (this.timerId !== null) return;
    this.scheduleNext();
  }

  stop(): void {
    this._stopped = true;
    this.generation++;
    this.giveUp?.();
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  async pollNow(): Promise<void> {
    if (this.inFlight && Date.now() - this.pollStartedAt >= STALLED_POLL_MS) {
      this.giveUp?.();
      await this.inFlight;
    }
    await this.executePoll();
  }

  private scheduleNext(delayMs?: number): void {
    if (this._stopped) return;
    const delay = delayMs ?? this.getAdaptiveInterval();
    const timerId = setTimeout(async () => {
      if (this._hidden && ++this._hiddenSkips % HIDDEN_CYCLE_DIVISOR !== 0) {
        // Nobody is looking — skip this cycle, keep the schedule alive.
        if (this.timerId !== null) this.scheduleNext();
        return;
      }
      if (!this.canPollInBackground || (await this.canPollInBackground())) {
        if (this.timerId === timerId) await this.executePoll();
      }
      if (this.timerId === timerId) this.scheduleNext();
    }, delay);
    this.timerId = timerId;
  }

  private executePoll(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this._stopped) return Promise.resolve();
    const generation = this.generation;
    const poll = this.runPoll(generation).finally(() => {
      if (this.inFlight === poll) this.inFlight = null;
    });
    this.inFlight = poll;
    return poll;
  }

  private async runPoll(generation: number): Promise<void> {
    this._isPolling = true;
    this._error = null;
    this.pollStartedAt = Date.now();
    const controller = new AbortController();
    const givenUp = new Promise<never>((_, reject) => {
      this.giveUp = () => reject(new PollTimeoutError());
    });

    try {
      const result = await within(
        POLL_LIMIT_MS,
        Promise.race([this.pollFn(controller.signal), givenUp]),
        () => new PollTimeoutError(),
      );
      if (this._stopped || generation !== this.generation) return;
      this._lastPollTime = new Date();
      this._onResult?.(result);
    } catch (error) {
      if (this._stopped || generation !== this.generation) return;
      this._error = error instanceof Error ? error : new Error(String(error));
      this._onError?.(this._error);
    } finally {
      // Stop any remaining batches when the deadline or a manual retry wins.
      controller.abort();
      this._isPolling = false;
      this.giveUp = null;
    }
  }

  private getAdaptiveInterval(): number {
    // Double interval when rate limit is low
    if (this._isRateLimitLow()) {
      return this.baseIntervalMs * 2;
    }
    return this.baseIntervalMs;
  }
}
