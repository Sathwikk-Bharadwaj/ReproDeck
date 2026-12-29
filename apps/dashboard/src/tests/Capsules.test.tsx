import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui/Toast";
import { CapsuleDetailView } from "../features/capsules/CapsuleDetailPage";
import type { CapsuleDetailOut } from "../types/api";

const BASE_CAPSULE: CapsuleDetailOut = {
  id: "cap1",
  project_id: "p1",
  project_name: "Checkout Staging",
  environment: "staging",
  session_id: null,
  original_session_ref: "ses_deleted_001",
  session_deleted_at: "2026-12-29T12:00:00Z",
  events_purged_at: null,
  title: "Cart total wrong after coupon",
  summary: "Coupon endpoint returned 500.",
  severity: "high",
  status: "investigating",
  tags: ["checkout"],
  ticket_ref: "BUG-402",
  time_start: "2026-12-29T10:00:00Z",
  time_end: "2026-12-29T10:00:18Z",
  seq_start: 1,
  seq_end: 6,
  completeness_status: "partial",
  completeness_reasons: ["Underlying session was deleted; raw event timeline is unavailable."],
  session_snapshot_json: {
    browser_family: "Chrome",
    os_family: "Windows",
    viewport: "1440x900",
    sdk_version: "0.1.0",
  },
  created_by: "u1",
  resolved_at: null,
  created_at: "2026-12-29T10:05:00Z",
  updated_at: "2026-12-29T10:05:00Z",
  session_unavailable: true,
  allowed_next_statuses: ["investigating", "open", "resolved", "wont_fix"],
  notes: [
    {
      id: "n1",
      capsule_id: "cap1",
      author_id: "u1",
      author_name: "Alice",
      note_type: "hypothesis",
      body: "Server may fail on SAVE50.",
      created_at: "2026-12-29T10:06:00Z",
    },
  ],
};

describe("CapsuleDetailView", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders honest deleted-session banner, snapshot, and hypothesis note", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [],
          next_cursor: null,
          has_more: false,
          sequence_gaps: { missing_count: 0, missing_sample: [] },
          session_unavailable: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <CapsuleDetailView initialCapsule={BASE_CAPSULE} />
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(
      screen.getByText(/Session unavailable — underlying raw session was deleted or purged/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText("ses_deleted_001").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("hypothesis")).toBeInTheDocument();
    expect(screen.getByText("Server may fail on SAVE50.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Chrome / Windows")).toBeInTheDocument();
    });
  });

  it("mints authenticated internal share link inside modal", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith("/share-links") && init?.method === "POST") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              link: {
                id: "l1",
                capsule_id: "cap1",
                expires_at: "2027-01-05T00:00:00Z",
                revoked_at: null,
                created_at: "2026-12-29T10:00:00Z",
              },
              token: "csh_secret_once",
              share_path: "/shared/csh_secret_once",
              notice: "Copy now",
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url.endsWith("/share-links")) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [],
            next_cursor: null,
            has_more: false,
            sequence_gaps: { missing_count: 0, missing_sample: [] },
            session_unavailable: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <CapsuleDetailView initialCapsule={BASE_CAPSULE} />
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Share/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Generate 7-day share link/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate 7-day share link/i }));
    await waitFor(() => {
      expect(screen.getByText(/\/shared\/csh_secret_once/)).toBeInTheDocument();
    });
  });
});
