import type {
  ApiErrorBody,
  AuthMeResponse,
  OverviewResponse,
  PaginatedEventsResponse,
  PaginatedSessionsResponse,
  ProjectEnvironment,
  ProjectOut,
  SdkKeyCreatedResponse,
  SdkKeyOut,
  SessionDetailOut,
} from "../types/api";

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000").replace(
  /\/+$/,
  "",
);

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string | null;

  constructor(status: number, code: string, message: string, requestId: string | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Unable to reach the ReproDeck API. Verify the backend is running.",
      null,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const reqIdHeader = response.headers.get("X-Request-ID");
  if (!response.ok) {
    try {
      const body = (await response.json()) as Partial<ApiErrorBody>;
      if (body.error) {
        throw new ApiError(
          response.status,
          body.error.code,
          body.error.message,
          body.error.request_id || reqIdHeader,
        );
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
    throw new ApiError(
      response.status,
      "HTTP_ERROR",
      `Request failed with HTTP ${response.status}.`,
      reqIdHeader,
    );
  }

  return (await response.json()) as T;
}

export const api = {
  // Auth
  me: () => requestJson<AuthMeResponse>("/api/v1/auth/me"),
  login: (email: string, password: string) =>
    requestJson<AuthMeResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (payload: { email: string; password: string; display_name: string }) =>
    requestJson<AuthMeResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  logout: () => requestJson<void>("/api/v1/auth/logout", { method: "POST" }),

  // Overview
  overview: () => requestJson<OverviewResponse>("/api/v1/overview"),

  // Projects
  listProjects: (includeArchived = false) =>
    requestJson<ProjectOut[]>(`/api/v1/projects?include_archived=${includeArchived}`),
  getProject: (projectId: string) => requestJson<ProjectOut>(`/api/v1/projects/${projectId}`),
  createProject: (payload: {
    name: string;
    environment: ProjectEnvironment;
    allowed_origins: string[];
    retention_days: number;
  }) =>
    requestJson<ProjectOut>("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateProject: (
    projectId: string,
    payload: {
      name?: string;
      allowed_origins?: string[];
      retention_days?: number;
      archived?: boolean;
    },
  ) =>
    requestJson<ProjectOut>(`/api/v1/projects/${projectId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // SDK keys
  listSdkKeys: (projectId: string) =>
    requestJson<SdkKeyOut[]>(`/api/v1/projects/${projectId}/sdk-keys`),
  createSdkKey: (projectId: string, label: string) =>
    requestJson<SdkKeyCreatedResponse>(`/api/v1/projects/${projectId}/sdk-keys`, {
      method: "POST",
      body: JSON.stringify({ label }),
    }),
  rotateSdkKey: (projectId: string, keyId: string) =>
    requestJson<SdkKeyCreatedResponse>(`/api/v1/projects/${projectId}/sdk-keys/${keyId}/rotate`, {
      method: "POST",
    }),
  revokeSdkKey: (projectId: string, keyId: string) =>
    requestJson<SdkKeyOut>(`/api/v1/projects/${projectId}/sdk-keys/${keyId}/revoke`, {
      method: "POST",
    }),

  // Sessions & events
  listSessions: (projectId: string, params?: { limit?: number; cursor?: string }) => {
    const qs = new URLSearchParams();
    qs.set("limit", String(params?.limit ?? 50));
    if (params?.cursor) qs.set("cursor", params.cursor);
    return requestJson<PaginatedSessionsResponse>(
      `/api/v1/projects/${projectId}/sessions?${qs.toString()}`,
    );
  },
  getSession: (sessionId: string) => requestJson<SessionDetailOut>(`/api/v1/sessions/${sessionId}`),
  listSessionEvents: (
    sessionId: string,
    params?: {
      limit?: number;
      cursor?: string;
      eventType?: string;
      order?: "sequence" | "occurred_at";
    },
  ) => {
    const qs = new URLSearchParams();
    qs.set("limit", String(params?.limit ?? 100));
    qs.set("order", params?.order ?? "sequence");
    if (params?.cursor) qs.set("cursor", params.cursor);
    if (params?.eventType) qs.set("event_type", params.eventType);
    return requestJson<PaginatedEventsResponse>(
      `/api/v1/sessions/${sessionId}/events?${qs.toString()}`,
    );
  },
  deleteSession: (sessionId: string) =>
    requestJson<void>(`/api/v1/sessions/${sessionId}`, { method: "DELETE" }),
};
