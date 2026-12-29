import { API_BASE_URL } from "./api";

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "unknown";
  if (ms < 5_000) return "just now";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export function formatUtcTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace("Z", "Z");
}

export function formatOffsetMs(startIso: string, currentIso: string): string {
  const diffMs = Date.parse(currentIso) - Date.parse(startIso);
  if (!Number.isFinite(diffMs)) return "+0.0s";
  if (diffMs < 0) return `${(diffMs / 1000).toFixed(1)}s`;
  return `+${(diffMs / 1000).toFixed(1)}s`;
}

export function formatDuration(startIso: string, endIso: string): string {
  const diffMs = Math.max(0, Date.parse(endIso) - Date.parse(startIso));
  if (!Number.isFinite(diffMs)) return "—";
  if (diffMs < 1000) return `${Math.round(diffMs)} ms`;
  const sec = Math.round(diffMs / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  return `${min}m ${sec % 60}s`;
}

export function buildSdkSnippet(environment: string): string {
  return `import { ReproDeck } from "@reprodeck/browser";

const repro = new ReproDeck({
  projectKey: "YOUR_WRITE_KEY_FROM_SDK_KEYS_TAB",
  endpoint: "${API_BASE_URL}",
  environment: "${environment}",
  capture: {
    pageViews: true,
    routeChanges: true,
    clicks: false, // opt-in using data-repro-id selectors
    clickSelectors: ["[data-repro-id]"],
    consoleErrors: true,
    networkMetadata: true,
  },
  privacy: {
    maskAllInputs: true,
    blockSelectors: ["[data-private]", ".sensitive", "input[type='password']"],
    captureText: false,
    stripQueryParams: true,
    stripFragments: true,
  },
});

repro.start();`;
}
