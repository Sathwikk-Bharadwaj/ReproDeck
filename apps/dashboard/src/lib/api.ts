import type {
  ApiErrorBody,
  AuthMeResponse,
  CapsuleDetailOut,
  CapsuleEventsResponse,
  CapsuleNoteOut,
  CapsuleNoteType,
  CapsuleSeverity,
  CapsuleStatus,
  OverviewResponse,
  PaginatedCapsulesResponse,
  PaginatedEventsResponse,
  PaginatedSessionsResponse,
  ProjectEnvironment,
  ProjectOut,
  ReplayPlanOut,
  ReplayRunDetailOut,
  ReplayRunOut,
  ReplayStepPlanItem,
  SdkKeyCreatedResponse,
  SdkKeyOut,
  SessionDetailOut,
  ShareLinkCreatedResponse,
  ShareLinkOut,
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

  // Bug Capsules (Phase 6 + V1 search & authenticated share links)
  createCapsule: (payload: {
    session_id: string;
    title: string;
    summary?: string | null;
    severity: CapsuleSeverity;
    status?: "draft" | "open";
    tags?: string[];
    ticket_ref?: string | null;
    time_start?: string | null;
    time_end?: string | null;
  }) =>
    requestJson<CapsuleDetailOut>("/api/v1/capsules", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listCapsules: (params?: {
    limit?: number;
    cursor?: string;
    project_id?: string;
    environment?: string;
    severity?: string;
    status?: string;
    q?: string;
  }) => {
    const qs = new URLSearchParams();
    qs.set("limit", String(params?.limit ?? 50));
    if (params?.cursor) qs.set("cursor", params.cursor);
    if (params?.project_id) qs.set("project_id", params.project_id);
    if (params?.environment) qs.set("environment", params.environment);
    if (params?.severity) qs.set("severity", params.severity);
    if (params?.status) qs.set("status", params.status);
    if (params?.q) qs.set("q", params.q);
    return requestJson<PaginatedCapsulesResponse>(`/api/v1/capsules?${qs.toString()}`);
  },
  getCapsule: (capsuleId: string) => requestJson<CapsuleDetailOut>(`/api/v1/capsules/${capsuleId}`),
  getCapsuleEvents: (
    capsuleId: string,
    params?: { limit?: number; cursor?: string; order?: "sequence" | "occurred_at" },
  ) => {
    const qs = new URLSearchParams();
    qs.set("limit", String(params?.limit ?? 100));
    qs.set("order", params?.order ?? "sequence");
    if (params?.cursor) qs.set("cursor", params.cursor);
    return requestJson<CapsuleEventsResponse>(
      `/api/v1/capsules/${capsuleId}/events?${qs.toString()}`,
    );
  },
  updateCapsule: (
    capsuleId: string,
    payload: {
      title?: string;
      summary?: string | null;
      severity?: CapsuleSeverity;
      status?: CapsuleStatus;
      tags?: string[];
      ticket_ref?: string | null;
    },
  ) =>
    requestJson<CapsuleDetailOut>(`/api/v1/capsules/${capsuleId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteCapsule: (capsuleId: string) =>
    requestJson<void>(`/api/v1/capsules/${capsuleId}`, { method: "DELETE" }),
  addCapsuleNote: (capsuleId: string, payload: { note_type: CapsuleNoteType; body: string }) =>
    requestJson<CapsuleNoteOut>(`/api/v1/capsules/${capsuleId}/notes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listShareLinks: (capsuleId: string) =>
    requestJson<ShareLinkOut[]>(`/api/v1/capsules/${capsuleId}/share-links`),
  createShareLink: (capsuleId: string, expiresInHours = 168) =>
    requestJson<ShareLinkCreatedResponse>(`/api/v1/capsules/${capsuleId}/share-links`, {
      method: "POST",
      body: JSON.stringify({ expires_in_hours: expiresInHours }),
    }),
  revokeShareLink: (capsuleId: string, linkId: string) =>
    requestJson<void>(`/api/v1/capsules/${capsuleId}/share-links/${linkId}`, {
      method: "DELETE",
    }),
  openSharedCapsule: (token: string) =>
    requestJson<CapsuleDetailOut>(`/api/v1/shared/capsules/${encodeURIComponent(token)}`),

  // Controlled Playwright Replay (Phase 9)
  getReplayPlan: (capsuleId: string) =>
    requestJson<ReplayPlanOut>(`/api/v1/capsules/${capsuleId}/replay-plan`),
  saveReplayPlan: (
    capsuleId: string,
    payload: {
      base_url: string;
      allowed_hosts: string[];
      steps: ReplayStepPlanItem[];
      expected_error_signature: string | null;
    },
  ) =>
    requestJson<ReplayPlanOut>(`/api/v1/capsules/${capsuleId}/replay-plan`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  triggerReplayRun: (capsuleId: string, timeoutMs?: number) =>
    requestJson<ReplayRunDetailOut>(`/api/v1/capsules/${capsuleId}/replay-runs`, {
      method: "POST",
      body: JSON.stringify(timeoutMs ? { timeout_ms: timeoutMs } : {}),
    }),
  listReplayRuns: (capsuleId: string) =>
    requestJson<ReplayRunOut[]>(`/api/v1/capsules/${capsuleId}/replay-runs`),
  getReplayRun: (runId: string) => requestJson<ReplayRunDetailOut>(`/api/v1/replay-runs/${runId}`),
  getReplayExportUrl: (capsuleId: string) =>
    `${API_BASE_URL}/api/v1/capsules/${capsuleId}/export/playwright`,
  getReplayScreenshotUrl: (runId: string) =>
    `${API_BASE_URL}/api/v1/replay-runs/${runId}/screenshot`,
};
