import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { ToastProvider } from "../components/ui/Toast";
import { AuthProvider } from "../features/auth/AuthContext";

function mockJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-ID": "req_test_123" },
  });
}

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("Dashboard routing, auth, overview & projects flows", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("redirects unauthenticated user to login screen", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      mockJson(
        { error: { code: "AUTHENTICATION_REQUIRED", message: "Sign in", request_id: "req_1", details: [] } },
        401,
      ),
    );
    renderAt("/");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Sign in to ReproDeck/i })).toBeInTheDocument();
    });
  });

  it("renders real overview metrics and API health when authenticated", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return Promise.resolve(
          mockJson({
            user: { id: "u1", email: "alice@example.test", display_name: "Alice", created_at: "2026-12-29T00:00:00Z" },
            workspaces: [{ id: "w1", name: "Alice Workspace", role: "owner", created_at: "2026-12-29T00:00:00Z" }],
          }),
        );
      }
      if (url.endsWith("/overview")) {
        return Promise.resolve(
          mockJson({
            sessions_last_24h: 3,
            ingestion_rejected_last_24h: 1,
            active_projects_count: 1,
            connected_projects_count: 1,
            open_capsules_count: 0,
            recent_capsules: [],
            projects_health: [
              {
                id: "p1",
                name: "Checkout Staging",
                environment: "staging",
                last_event_at: new Date().toISOString(),
                sessions_24h: 3,
                errors_24h: 2,
                connected: true,
              },
            ],
            top_error_types: [{ event_type: "console.error", error_type: "TypeError", count: 2 }],
          }),
        );
      }
      if (url.endsWith("/health/live")) {
        return Promise.resolve(mockJson({ status: "ok", service: "reprodeck-api", timestamp: "2026-12-29T00:00:00Z" }));
      }
      return Promise.resolve(mockJson({ status: "ready", database: "ok", timestamp: "2026-12-29T00:00:00Z", reason: null }));
    });

    renderAt("/");
    await waitFor(() => {
      expect(screen.getByText("API + DB READY")).toBeInTheDocument();
      expect(screen.getByText("Checkout Staging")).toBeInTheDocument();
      expect(screen.getByText("TypeError")).toBeInTheDocument();
      expect(screen.getByText("1 / 1")).toBeInTheDocument();
    });
  });

  it("displays structured error state with request_id when overview fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return Promise.resolve(
          mockJson({
            user: { id: "u1", email: "alice@example.test", display_name: "Alice", created_at: "2026-12-29T00:00:00Z" },
            workspaces: [{ id: "w1", name: "Alice Workspace", role: "owner", created_at: "2026-12-29T00:00:00Z" }],
          }),
        );
      }
      if (url.endsWith("/overview")) {
        return Promise.resolve(
          mockJson(
            {
              error: {
                code: "INTERNAL_SERVER_ERROR",
                message: "Database query failed.",
                request_id: "req_err_789",
                details: [],
              },
            },
            500,
          ),
        );
      }
      return Promise.resolve(mockJson({ status: "ok", service: "reprodeck-api", timestamp: "2026-12-29T00:00:00Z" }));
    });

    renderAt("/");
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Database query failed.");
      expect(screen.getByText(/req_err_789/)).toBeInTheDocument();
    });
  });

  it("shows once-only SDK write key modal after issuing a key", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/auth/me")) {
        return Promise.resolve(
          mockJson({
            user: { id: "u1", email: "alice@example.test", display_name: "Alice", created_at: "2026-12-29T00:00:00Z" },
            workspaces: [{ id: "w1", name: "Alice Workspace", role: "owner", created_at: "2026-12-29T00:00:00Z" }],
          }),
        );
      }
      if (url.endsWith("/projects/p1")) {
        return Promise.resolve(
          mockJson({
            id: "p1",
            workspace_id: "w1",
            name: "Checkout Staging",
            environment: "staging",
            allowed_origins: ["http://localhost:5174"],
            retention_days: 30,
            archived_at: null,
            created_at: "2026-12-29T00:00:00Z",
            updated_at: "2026-12-29T00:00:00Z",
          }),
        );
      }
      if (url.endsWith("/projects/p1/sdk-keys") && method === "GET") {
        return Promise.resolve(mockJson([]));
      }
      if (url.endsWith("/projects/p1/sdk-keys") && method === "POST") {
        return Promise.resolve(
          mockJson(
            {
              key: {
                id: "k1",
                project_id: "p1",
                label: "Staging Key",
                key_prefix: "rdk_abcd1234",
                last_used_at: null,
                revoked_at: null,
                created_at: "2026-12-29T00:00:00Z",
              },
              raw_key: "rdk_abcd1234_once_only_secret_value",
              notice: "Copy now",
            },
            201,
          ),
        );
      }
      return Promise.resolve(mockJson({}));
    });

    renderAt("/projects/p1");
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /SDK Keys/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("tab", { name: /SDK Keys/i }));
    fireEvent.change(screen.getByLabelText("New write key label"), {
      target: { value: "Staging Key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Issue write key/i }));

    await waitFor(() => {
      expect(screen.getByText("Copy your SDK write key now")).toBeInTheDocument();
      expect(screen.getByText("rdk_abcd1234_once_only_secret_value")).toBeInTheDocument();
    });
  });
});
