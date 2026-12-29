import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ui/Toast";
import { ReplayPanel } from "../features/capsules/ReplayPanel";
import * as apiModule from "../lib/api";

describe("ReplayPanel", () => {
  it("renders the honest disclaimer, allows editing steps, and displays diverged run safely", async () => {
    vi.spyOn(apiModule.api, "getReplayPlan").mockResolvedValue({
      id: null,
      capsule_id: "cap-1",
      project_id: "proj-1",
      base_url: "http://127.0.0.1:5174",
      allowed_hosts: ["127.0.0.1"],
      steps: [{ step_no: 1, action: "navigate", target: "/checkout", source_event_seq: 1 }],
      expected_error_signature: "HTTP 500 /api/cart/coupon",
      is_saved: false,
      worker_notice:
        "Controlled Playwright reproduction attempt — not deterministic recreation of the original browser runtime.",
      updated_at: null,
    });
    vi.spyOn(apiModule.api, "listReplayRuns").mockResolvedValue([
      {
        id: "run-12345678",
        capsule_id: "cap-1",
        plan_id: null,
        project_id: "proj-1",
        triggered_by: "user-1",
        status: "diverged",
        target_base_url: "http://127.0.0.1:5174",
        allowed_hosts: ["127.0.0.1"],
        timeout_ms: 20000,
        reproduced_expected_error: false,
        observed_errors_json: [{ kind: "blocked", message: "<img src=x onerror=alert(1)>" }],
        divergence_summary: "Expected signature not observed.",
        has_screenshot: false,
        worker_notice: "Controlled Playwright reproduction attempt",
        started_at: new Date().toISOString(),
        finished_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      },
    ]);
    vi.spyOn(apiModule.api, "getReplayRun").mockResolvedValue({
      id: "run-12345678",
      capsule_id: "cap-1",
      plan_id: null,
      project_id: "proj-1",
      triggered_by: "user-1",
      status: "diverged",
      target_base_url: "http://127.0.0.1:5174",
      allowed_hosts: ["127.0.0.1"],
      timeout_ms: 20000,
      reproduced_expected_error: false,
      observed_errors_json: [{ kind: "blocked", message: "<img src=x onerror=alert(1)>" }],
      divergence_summary: "Expected signature not observed.",
      has_screenshot: false,
      worker_notice: "Controlled Playwright reproduction attempt",
      started_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      steps: [
        {
          id: "step-1",
          step_no: 1,
          action: "navigate",
          target: "/checkout",
          status: "passed",
          duration_ms: 120,
          error_message: null,
        },
      ],
    });
    const saveSpy = vi.spyOn(apiModule.api, "saveReplayPlan").mockResolvedValue({
      id: "plan-1",
      capsule_id: "cap-1",
      project_id: "proj-1",
      base_url: "http://127.0.0.1:5174",
      allowed_hosts: ["127.0.0.1"],
      steps: [
        { step_no: 1, action: "navigate", target: "/checkout" },
        { step_no: 2, action: "click", target: "#apply" },
      ],
      expected_error_signature: "HTTP 500 /api/cart/coupon",
      is_saved: true,
      worker_notice: "Controlled Playwright reproduction attempt",
      updated_at: new Date().toISOString(),
    });

    render(
      <ToastProvider>
        <ReplayPanel capsuleId="cap-1" />
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText(/not deterministic recreation/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Expected signature not observed.")).toBeInTheDocument();
    // XSS payload must render strictly as literal text, never an <img> element.
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add step/i }));
    fireEvent.change(screen.getByLabelText("Step 2 action"), { target: { value: "click" } });
    fireEvent.change(screen.getByLabelText("Step 2 target"), { target: { value: "#apply" } });
    fireEvent.click(screen.getByRole("button", { name: /save plan/i }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        "cap-1",
        expect.objectContaining({
          steps: expect.arrayContaining([
            expect.objectContaining({ action: "click", target: "#apply" }),
          ]),
        }),
      );
    });
  });
});
