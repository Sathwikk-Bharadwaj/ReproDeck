import { installClickCollector } from "./collectors/clicks.js";
import { installErrorCollectors } from "./collectors/errors.js";
import { installNavigationCollector } from "./collectors/navigation.js";
import { installNetworkCollector } from "./collectors/network.js";
import { normalizeEvent } from "./normalizer/normalize.js";
import { SessionManager } from "./session/manager.js";
import { BatchQueue, type FetchLike } from "./transport/queue.js";
import type {
  CaptureConfig,
  EventType,
  PrivacyConfig,
  ReproDeckOptions,
  ResolvedReproDeckConfig,
  SessionConfig,
  TransportConfig,
} from "./types.js";

export const SDK_VERSION = "0.1.0";
export const PAYLOAD_SCHEMA_VERSION = 1 as const;

export const DEFAULT_CAPTURE_CONFIG: Readonly<CaptureConfig> = Object.freeze({
  pageViews: true,
  routeChanges: true,
  clicks: false,
  clickSelectors: ["[data-repro-id]"],
  consoleErrors: true,
  windowErrors: true,
  promiseRejections: true,
  networkMetadata: true,
});

export const DEFAULT_PRIVACY_CONFIG: Readonly<PrivacyConfig> = Object.freeze({
  maskAllInputs: true,
  blockSelectors: ["[data-private]", ".sensitive", "input[type='password']"],
  captureText: false,
  stripQueryParams: true,
  stripFragments: true,
});

export const DEFAULT_TRANSPORT_CONFIG: Readonly<TransportConfig> = Object.freeze({
  maxBatchSize: 25,
  maxQueueSize: 200,
  flushIntervalMs: 5000,
  maxRetries: 3,
  maxKeepaliveBytes: 60 * 1024,
  baseRetryDelayMs: 500,
  maxRetryDelayMs: 10_000,
});

export const DEFAULT_SESSION_CONFIG: Readonly<SessionConfig> = Object.freeze({
  inactivityTimeoutMs: 30 * 60 * 1000,
  maxDurationMs: 4 * 60 * 60 * 1000,
  storageKey: "reprodeck_session_v1",
});

/** Resolve user options against privacy-first defaults without mutating global constants. */
export function resolveConfig(options: ReproDeckOptions): ResolvedReproDeckConfig {
  if (!options.projectKey.trim()) {
    throw new Error("ReproDeck: projectKey is required.");
  }
  if (!options.endpoint.trim()) {
    throw new Error("ReproDeck: endpoint is required.");
  }

  return {
    projectKey: options.projectKey.trim(),
    endpoint: options.endpoint.trim().replace(/\/+$/, ""),
    environment: options.environment ?? "development",
    debug: options.debug ?? false,
    capture: {
      ...DEFAULT_CAPTURE_CONFIG,
      ...options.capture,
      clickSelectors: [
        ...(options.capture?.clickSelectors ?? DEFAULT_CAPTURE_CONFIG.clickSelectors),
      ],
    },
    privacy: {
      ...DEFAULT_PRIVACY_CONFIG,
      ...options.privacy,
      blockSelectors: [
        ...(options.privacy?.blockSelectors ?? DEFAULT_PRIVACY_CONFIG.blockSelectors),
      ],
    },
    transport: {
      ...DEFAULT_TRANSPORT_CONFIG,
      ...options.transport,
    },
    session: {
      ...DEFAULT_SESSION_CONFIG,
      ...options.session,
    },
  };
}

/**
 * ReproDeck browser SDK public client.
 * Captures privacy-filtered events asynchronously without blocking the host application.
 */
export class ReproDeck {
  public readonly config: ResolvedReproDeckConfig;
  private readonly sessionManager: SessionManager;
  private readonly queue: BatchQueue;
  private cleanups: Array<() => void> = [];
  private started = false;

  constructor(options: ReproDeckOptions, internal?: { fetchImpl?: FetchLike }) {
    this.config = resolveConfig(options);
    this.sessionManager = new SessionManager(this.config.session);

    // Capture the unwrapped global fetch BEFORE installNetworkCollector patches window.fetch.
    const rawFetch: FetchLike =
      internal?.fetchImpl ??
      ((input: string, init: RequestInit) => globalThis.fetch(input, init));

    this.queue = new BatchQueue({
      config: this.config,
      sessionManager: this.sessionManager,
      sdkVersion: SDK_VERSION,
      fetchImpl: rawFetch,
      onDebug: (evt, meta) => {
        if (this.config.debug && typeof console !== "undefined") {
          console.info(`[ReproDeck] ${evt}`, meta ?? {});
        }
      },
    });
  }

  public start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    const emit = (
      eventType: EventType,
      data: Record<string, unknown>,
      route: string,
    ): void => {
      try {
        const { sessionId, sequenceNo } = this.sessionManager.nextSequence();
        const envelope = normalizeEvent({
          sequenceNo,
          eventType,
          route,
          data,
        });
        this.queue.enqueue(sessionId, envelope);
      } catch {
        // Never allow SDK errors to propagate into the host app.
      }
    };

    const { capture, privacy } = this.config;
    if (capture.pageViews || capture.routeChanges) {
      this.cleanups.push(
        installNavigationCollector({
          pageViews: capture.pageViews,
          routeChanges: capture.routeChanges,
          privacy,
          emit,
        }),
      );
    }
    if (capture.clicks) {
      this.cleanups.push(
        installClickCollector({
          clickSelectors: capture.clickSelectors,
          privacy,
          emit,
        }),
      );
    }
    if (capture.consoleErrors || capture.windowErrors || capture.promiseRejections) {
      this.cleanups.push(
        installErrorCollectors({
          consoleErrors: capture.consoleErrors,
          windowErrors: capture.windowErrors,
          promiseRejections: capture.promiseRejections,
          privacy,
          emit,
        }),
      );
    }
    if (capture.networkMetadata) {
      this.cleanups.push(
        installNetworkCollector({
          ingestEndpointUrl: `${this.config.endpoint}/api/v1/ingest/events`,
          privacy,
          emit,
        }),
      );
    }

    if (typeof window !== "undefined") {
      const onPageHide = (): void => {
        void this.queue.flush();
      };
      const onVisibilityChange = (): void => {
        if (document.visibilityState === "hidden") {
          void this.queue.flush();
        }
      };
      window.addEventListener("pagehide", onPageHide);
      document.addEventListener("visibilitychange", onVisibilityChange);
      this.cleanups.push(() => {
        window.removeEventListener("pagehide", onPageHide);
        document.removeEventListener("visibilitychange", onVisibilityChange);
      });
    }

    this.queue.startTimer();
  }

  public identifySession(): string {
    return this.sessionManager.getSessionId();
  }

  public getQueueSize(): number {
    return this.queue.getQueueSize();
  }

  public getDroppedEventsCount(): number {
    return this.queue.getDroppedCount();
  }

  public async flush(): Promise<void> {
    await this.queue.flush();
  }

  public async shutdown(): Promise<void> {
    if (!this.started) {
      return;
    }
    this.started = false;
    this.queue.stopTimer();
    for (const cleanup of this.cleanups) {
      try {
        cleanup();
      } catch {
        // Ignore teardown failures.
      }
    }
    this.cleanups = [];
    await this.queue.flush();
  }
}

export type {
  CaptureConfig,
  ClientContext,
  EventEnvelope,
  EventType,
  IngestBatchPayload,
  PrivacyConfig,
  ProjectEnvironment,
  ReproDeckOptions,
  ResolvedReproDeckConfig,
  SessionConfig,
  TransportConfig,
} from "./types.js";
