/** Canonical event types aligned with docs/api/event-v1.schema.json. */
export type EventType =
  | "page.view"
  | "route.change"
  | "interaction.click"
  | "console.error"
  | "window.error"
  | "promise.rejection"
  | "network.completed";

export type ProjectEnvironment =
  | "local"
  | "development"
  | "test"
  | "staging"
  | "production";

export interface CaptureConfig {
  pageViews: boolean;
  routeChanges: boolean;
  /** Opt-in by default to avoid noisy or unintended DOM interaction capture. */
  clicks: boolean;
  clickSelectors: string[];
  consoleErrors: boolean;
  windowErrors: boolean;
  promiseRejections: boolean;
  networkMetadata: boolean;
}

export interface PrivacyConfig {
  maskAllInputs: boolean;
  blockSelectors: string[];
  captureText: boolean;
  stripQueryParams: boolean;
  stripFragments: boolean;
}

export interface TransportConfig {
  maxBatchSize: number;
  maxQueueSize: number;
  flushIntervalMs: number;
  maxRetries: number;
  /** Browsers cap fetch(..., { keepalive: true }) bodies at 64 KiB. */
  maxKeepaliveBytes: number;
}

export interface ReproDeckOptions {
  projectKey: string;
  endpoint: string;
  environment?: ProjectEnvironment;
  debug?: boolean;
  capture?: Partial<CaptureConfig>;
  privacy?: Partial<PrivacyConfig>;
  transport?: Partial<TransportConfig>;
}

export interface ResolvedReproDeckConfig {
  projectKey: string;
  endpoint: string;
  environment: ProjectEnvironment;
  debug: boolean;
  capture: CaptureConfig;
  privacy: PrivacyConfig;
  transport: TransportConfig;
}

export interface EventEnvelope<TData extends Record<string, unknown> = Record<string, unknown>> {
  event_id: string;
  sequence_no: number;
  event_type: EventType;
  occurred_at: string | null;
  payload_version: 1;
  route: string | null;
  data: TData;
}
