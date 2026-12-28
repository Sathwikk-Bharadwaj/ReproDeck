import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../app/App";

function mockResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Dashboard Phase 1 shell", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("displays healthy API and ready database states", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/health/live")) {
        return Promise.resolve(
          mockResponse({
            status: "ok",
            service: "reprodeck-api",
            timestamp: "2026-12-28T10:00:00Z",
          }),
        );
      }
      return Promise.resolve(
        mockResponse({
          status: "ready",
          database: "ok",
          timestamp: "2026-12-28T10:00:00Z",
          reason: null,
        }),
      );
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("OK")).toBeInTheDocument();
      expect(screen.getByText("READY")).toBeInTheDocument();
    });
    expect(screen.getByText(/reprodeck-api/)).toBeInTheDocument();
  });

  it("displays degraded database state when readiness returns 503", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith("/health/live")) {
        return Promise.resolve(
          mockResponse({
            status: "ok",
            service: "reprodeck-api",
            timestamp: "2026-12-28T10:00:00Z",
          }),
        );
      }
      return Promise.resolve(
        mockResponse(
          {
            status: "degraded",
            database: "unavailable",
            timestamp: "2026-12-28T10:00:00Z",
            reason: "database_unreachable",
          },
          503,
        ),
      );
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("OK")).toBeInTheDocument();
      expect(screen.getByText("DEGRADED")).toBeInTheDocument();
    });
    expect(screen.getByText(/database_unreachable/)).toBeInTheDocument();
  });

  it("displays unreachable state when backend fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("UNREACHABLE")).toBeInTheDocument();
      expect(screen.getByText("UNKNOWN")).toBeInTheDocument();
    });
    expect(screen.getByText(/Unable to reach the FastAPI backend/)).toBeInTheDocument();
  });
});
