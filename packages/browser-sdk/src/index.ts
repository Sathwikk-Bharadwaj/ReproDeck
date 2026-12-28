import type {
  CaptureConfig,
  PrivacyConfig,
  ReproDeckOptions,
  ResolvedReproDeckConfig,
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
});

/**
 * Resolve user options against privacy-first defaults without mutating global constants.
 * Collectors, redaction engine, and batch transport land in Phase 4.
 */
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
  };
}

export type {
  CaptureConfig,
  EventEnvelope,
  EventType,
  PrivacyConfig,
  ProjectEnvironment,
  ReproDeckOptions,
  ResolvedReproDeckConfig,
  TransportConfig,
} from "./types.js";
