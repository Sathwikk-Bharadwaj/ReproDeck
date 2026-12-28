export interface LiveHealthResponse {
  status: "ok";
  service: string;
  timestamp: string;
}

export interface ReadyHealthResponse {
  status: "ready" | "degraded";
  database: "ok" | "unavailable";
  timestamp: string;
  reason?: string | null;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000").replace(
  /\/+$/,
  "",
);

export interface BackendHealthSnapshot {
  live: LiveHealthResponse | null;
  ready: ReadyHealthResponse | null;
  errorMessage: string | null;
  apiBaseUrl: string;
}

export async function fetchBackendHealth(signal?: AbortSignal): Promise<BackendHealthSnapshot> {
  try {
    const [liveRes, readyRes] = await Promise.all([
      fetch(`${API_BASE_URL}/api/v1/health/live`, { signal }),
      fetch(`${API_BASE_URL}/api/v1/health/ready`, { signal }),
    ]);

    const live: LiveHealthResponse | null = liveRes.ok
      ? ((await liveRes.json()) as LiveHealthResponse)
      : null;

    const ready: ReadyHealthResponse | null =
      readyRes.ok || readyRes.status === 503
        ? ((await readyRes.json()) as ReadyHealthResponse)
        : null;

    if (!live) {
      return {
        live: null,
        ready,
        errorMessage: `Liveness probe returned HTTP ${liveRes.status}.`,
        apiBaseUrl: API_BASE_URL,
      };
    }

    return {
      live,
      ready,
      errorMessage: null,
      apiBaseUrl: API_BASE_URL,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    return {
      live: null,
      ready: null,
      errorMessage: "Unable to reach the FastAPI backend. Start it locally or check VITE_API_BASE_URL.",
      apiBaseUrl: API_BASE_URL,
    };
  }
}
