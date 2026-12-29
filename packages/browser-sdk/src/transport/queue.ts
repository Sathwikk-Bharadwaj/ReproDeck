import { detectClientContext } from "../normalizer/normalize.js";
import { generateBatchId, type SessionManager } from "../session/manager.js";
import type { EventEnvelope, IngestBatchPayload, ResolvedReproDeckConfig } from "../types.js";

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const encoder = new TextEncoder();

function byteLength(text: string): number {
  return encoder.encode(text).byteLength;
}

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function computeBackoffMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  retryAfterHeader: string | null,
): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, maxDelayMs);
    }
  }
  const exponential = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
  // Decorrelated jitter prevents thundering herds when an outage recovers.
  return Math.round(exponential * (0.5 + Math.random() * 0.5));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Bounded in-memory event batch queue using fetch(..., { keepalive: true }) (ADR-0006).
 * Captures the unwrapped fetch reference at construction to avoid self-instrumentation.
 */
export class BatchQueue {
  private readonly config: ResolvedReproDeckConfig;
  private readonly sessionManager: SessionManager;
  private readonly fetchImpl: FetchLike;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly sdkVersion: string;
  private readonly ingestUrl: string;

  private queue: Array<{ sessionId: string; event: EventEnvelope }> = [];
  private droppedEventsCount = 0;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;
  private disabledPermanently = false;
  private readonly onDebug?: (event: string, meta?: Record<string, unknown>) => void;

  constructor(params: {
    config: ResolvedReproDeckConfig;
    sessionManager: SessionManager;
    sdkVersion: string;
    fetchImpl?: FetchLike;
    sleepImpl?: (ms: number) => Promise<void>;
    onDebug?: (event: string, meta?: Record<string, unknown>) => void;
  }) {
    this.config = params.config;
    this.sessionManager = params.sessionManager;
    this.sdkVersion = params.sdkVersion;
    this.ingestUrl = `${params.config.endpoint}/api/v1/ingest/events`;
    this.fetchImpl =
      params.fetchImpl ??
      ((input: string, init: RequestInit) => globalThis.fetch(input, init));
    this.sleepImpl = params.sleepImpl ?? defaultSleep;
    if (params.onDebug) {
      this.onDebug = params.onDebug;
    }
  }

  public startTimer(): void {
    if (this.flushTimer !== null) {
      return;
    }
    this.flushTimer = setInterval(() => {
      void this.flush();
    }, this.config.transport.flushIntervalMs);
  }

  public stopTimer(): void {
    if (this.flushTimer !== null) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  public getQueueSize(): number {
    return this.queue.length;
  }

  public getDroppedCount(): number {
    return this.droppedEventsCount;
  }

  public isDisabled(): boolean {
    return this.disabledPermanently;
  }

  public enqueue(sessionId: string, event: EventEnvelope): void {
    if (this.disabledPermanently) {
      return;
    }
    if (this.queue.length >= this.config.transport.maxQueueSize) {
      this.queue.shift();
      this.droppedEventsCount += 1;
      this.debug("queue_full_dropped_oldest", { dropped_total: this.droppedEventsCount });
    }
    this.queue.push({ sessionId, event });
    this.debug("event_queued", {
      event_type: event.event_type,
      sequence_no: event.sequence_no,
      queue_size: this.queue.length,
    });

    if (this.queue.length >= this.config.transport.maxBatchSize) {
      void this.flush();
    }
  }

  public async flush(): Promise<void> {
    if (this.flushing) {
      return this.flushing;
    }
    if (this.queue.length === 0 || this.disabledPermanently) {
      return;
    }

    this.flushing = this.drainQueue().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async drainQueue(): Promise<void> {
    while (this.queue.length > 0 && !this.disabledPermanently) {
      const targetSessionId = this.queue[0]?.sessionId;
      if (!targetSessionId) break;

      const batchEvents: EventEnvelope[] = [];
      let consumed = 0;

      // Keep contiguous events belonging to the same session within count + keepalive byte caps.
      for (const item of this.queue) {
        if (item.sessionId !== targetSessionId) break;
        if (batchEvents.length >= this.config.transport.maxBatchSize) break;

        batchEvents.push(item.event);
        const preview = this.buildPayload(targetSessionId, batchEvents);
        if (
          batchEvents.length > 1 &&
          byteLength(JSON.stringify(preview)) > this.config.transport.maxKeepaliveBytes
        ) {
          batchEvents.pop();
          break;
        }
        consumed += 1;
      }

      if (consumed === 0) {
        break;
      }

      this.queue.splice(0, consumed);
      const payload = this.buildPayload(targetSessionId, batchEvents);
      const body = JSON.stringify(payload);
      await this.sendWithRetry(body, batchEvents.length);
    }
  }

  private buildPayload(sessionId: string, events: EventEnvelope[]): IngestBatchPayload {
    return {
      session_id: sessionId || this.sessionManager.getSessionId(),
      sdk_version: this.sdkVersion,
      environment: this.config.environment,
      batch_id: generateBatchId(),
      dropped_events_count: this.droppedEventsCount,
      client_context: detectClientContext(),
      events,
    };
  }

  private async sendWithRetry(body: string, eventCount: number): Promise<void> {
    const maxRetries = this.config.transport.maxRetries;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const response = await this.fetchImpl(this.ingestUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.config.projectKey}`,
            "Content-Type": "application/json",
          },
          body,
          keepalive: byteLength(body) <= this.config.transport.maxKeepaliveBytes,
        });

        if (response.ok) {
          this.debug("batch_sent", { event_count: eventCount, status: response.status });
          return;
        }

        if (response.status === 401 || response.status === 403) {
          this.disabledPermanently = true;
          this.queue = [];
          this.debug("auth_permanent_failure_stopped", { status: response.status });
          return;
        }

        if (!isTransientStatus(response.status)) {
          // Permanent validation/size failure (400/413/422): do not retry indefinitely.
          this.debug("permanent_failure_dropped", { status: response.status });
          return;
        }

        if (attempt < maxRetries) {
          const delay = computeBackoffMs(
            attempt,
            this.config.transport.baseRetryDelayMs,
            this.config.transport.maxRetryDelayMs,
            response.headers.get("Retry-After"),
          );
          this.debug("transient_retry", { attempt: attempt + 1, status: response.status, delay });
          await this.sleepImpl(delay);
        } else {
          this.droppedEventsCount += eventCount;
          this.debug("retries_exhausted_dropped", { event_count: eventCount });
        }
      } catch {
        if (attempt < maxRetries) {
          const delay = computeBackoffMs(
            attempt,
            this.config.transport.baseRetryDelayMs,
            this.config.transport.maxRetryDelayMs,
            null,
          );
          this.debug("network_error_retry", { attempt: attempt + 1, delay });
          await this.sleepImpl(delay);
        } else {
          this.droppedEventsCount += eventCount;
          this.debug("network_retries_exhausted_dropped", { event_count: eventCount });
        }
      }
    }
  }

  private debug(event: string, meta?: Record<string, unknown>): void {
    if (this.config.debug) {
      this.onDebug?.(event, meta);
    }
  }
}
