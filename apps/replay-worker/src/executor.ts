import { chromium, type Browser, type BrowserContext } from "playwright-core";
import { assertUrlAllowed, normalizeHostname, ReplayBlockedError, type SsrfPolicy } from "./ssrf.js";

export interface ReplayJobStep {
  step_no: number;
  action: "navigate" | "click";
  target: string;
}

export interface ReplayJobRequest {
  run_id: string;
  base_url: string;
  allowed_hosts: string[];
  allow_loopback_hosts?: string[];
  steps: ReplayJobStep[];
  expected_error_signature?: string | null;
  timeout_ms?: number;
}

export interface ReplayStepResult {
  step_no: number;
  action: "navigate" | "click";
  target: string;
  status: "passed" | "failed" | "blocked" | "skipped";
  duration_ms: number | null;
  error_message: string | null;
}

export interface ObservedError {
  kind: "console.error" | "pageerror" | "network.5xx" | "blocked";
  message: string;
}

export interface ReplayJobResponse {
  run_id: string;
  status: "completed" | "diverged" | "failed" | "blocked" | "timed_out";
  reproduced_expected_error: boolean;
  observed_errors: ObservedError[];
  divergence_summary: string | null;
  steps: ReplayStepResult[];
  screenshot_b64: string | null;
}

const MAX_STEPS = 25;
const MAX_REDIRECT_HOPS = 5;
const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function fetchWithCheckedRedirects(
  route: import("playwright-core").Route,
  policy: SsrfPolicy,
): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  let currentUrl = route.request().url();
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    await assertUrlAllowed(currentUrl, policy);
    const response = await route.fetch({
      url: currentUrl,
      maxRedirects: 0,
      timeout: 5000,
    });
    const status = response.status();
    const headers = response.headers();
    const location = headers["location"];
    if (REDIRECT_STATUSES.has(status) && location) {
      if (hop === MAX_REDIRECT_HOPS) {
        throw new ReplayBlockedError(currentUrl, "Exceeded maximum redirect hops");
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    const body = await response.body();
    return { status, headers, body };
  }
  throw new ReplayBlockedError(currentUrl, "Exceeded maximum redirect hops");
}

export async function executeReplayJob(job: ReplayJobRequest): Promise<ReplayJobResponse> {
  const timeoutMs = Math.min(Math.max(Number(job.timeout_ms ?? 20000), 1000), 30000);
  const policy: SsrfPolicy = {
    allowedHosts: new Set(job.allowed_hosts.map(normalizeHostname)),
    allowLoopbackHosts: new Set((job.allow_loopback_hosts ?? []).map(normalizeHostname)),
  };
  const steps = job.steps.slice(0, MAX_STEPS);
  const observedErrors: ObservedError[] = [];
  const stepResults: ReplayStepResult[] = [];
  let blockedError: ReplayBlockedError | null = null;
  let timedOut = false;
  let failedStepMsg: string | null = null;
  let screenshotB64: string | null = null;

  const deadline = Date.now() + timeoutMs;

  // Validate base_url BEFORE even launching Chromium.
  try {
    await assertUrlAllowed(job.base_url, policy);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Blocked target URL";
    return {
      run_id: job.run_id,
      status: "blocked",
      reproduced_expected_error: false,
      observed_errors: [{ kind: "blocked", message: msg.slice(0, 300) }],
      divergence_summary: msg.slice(0, 500),
      steps: steps.map((s) => ({
        step_no: s.step_no,
        action: s.action,
        target: s.target,
        status: "blocked",
        duration_ms: null,
        error_message: msg.slice(0, 300),
      })),
      screenshot_b64: null,
    };
  }

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;

  try {
    const launchArgs =
      process.env.REPLAY_NO_SANDBOX === "true"
        ? ["--no-sandbox", "--disable-setuid-sandbox"]
        : [];
    browser = await chromium.launch({ headless: true, args: launchArgs });
    context = await browser.newContext({
      acceptDownloads: false,
      bypassCSP: false,
      permissions: [],
      serviceWorkers: "block",
      viewport: { width: 1280, height: 800 },
    });

    await context.route("**/*", async (route) => {
      try {
        const result = await fetchWithCheckedRedirects(route, policy);
        await route.fulfill({
          status: result.status,
          headers: result.headers,
          body: result.body,
        });
      } catch (err) {
        if (err instanceof ReplayBlockedError) {
          blockedError = blockedError ?? err;
          observedErrors.push({ kind: "blocked", message: err.message.slice(0, 300) });
          await route.abort("blockedbyclient");
          return;
        }
        await route.abort("failed");
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(5000);

    page.on("pageerror", (err) => {
      if (observedErrors.length < 25) {
        observedErrors.push({ kind: "pageerror", message: err.message.slice(0, 300) });
      }
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && observedErrors.length < 25) {
        observedErrors.push({ kind: "console.error", message: msg.text().slice(0, 300) });
      }
    });
    page.on("response", (res) => {
      if (res.status() >= 500 && observedErrors.length < 25) {
        observedErrors.push({
          kind: "network.5xx",
          message: `HTTP ${res.status()} ${res.url().split("?")[0] ?? ""}`.slice(0, 300),
        });
      }
    });

    let stopRemaining = false;
    for (const step of steps) {
      if (stopRemaining) {
        stepResults.push({
          step_no: step.step_no,
          action: step.action,
          target: step.target,
          status: "skipped",
          duration_ms: null,
          error_message: "Skipped due to earlier step failure or block.",
        });
        continue;
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        timedOut = true;
        stopRemaining = true;
        stepResults.push({
          step_no: step.step_no,
          action: step.action,
          target: step.target,
          status: "failed",
          duration_ms: 0,
          error_message: "Overall replay timeout exceeded.",
        });
        continue;
      }

      const stepTimeout = Math.min(5000, remainingMs);
      const started = Date.now();
      try {
        if (step.action === "navigate") {
          if (!step.target.startsWith("/") || step.target.startsWith("//")) {
            throw new ReplayBlockedError(step.target, "Navigate target must be root-relative.");
          }
          const dest = new URL(step.target, job.base_url).toString();
          await assertUrlAllowed(dest, policy);
          await page.goto(dest, { waitUntil: "domcontentloaded", timeout: stepTimeout });
        } else if (step.action === "click") {
          await page.locator(step.target).first().click({ timeout: stepTimeout });
          await page.waitForTimeout(150);
        }
        if (blockedError !== null) {
          throw blockedError;
        }
        stepResults.push({
          step_no: step.step_no,
          action: step.action,
          target: step.target,
          status: "passed",
          duration_ms: Date.now() - started,
          error_message: null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Step failed";
        const isBlocked = err instanceof ReplayBlockedError || blockedError !== null;
        if (isBlocked && blockedError === null && err instanceof ReplayBlockedError) {
          blockedError = err;
        }
        if (msg.toLowerCase().includes("timeout")) {
          timedOut = true;
        } else if (!isBlocked) {
          failedStepMsg = msg.slice(0, 300);
        }
        stopRemaining = true;
        stepResults.push({
          step_no: step.step_no,
          action: step.action,
          target: step.target,
          status: isBlocked ? "blocked" : "failed",
          duration_ms: Date.now() - started,
          error_message: msg.slice(0, 300),
        });
      }
    }

    const expectedSig = job.expected_error_signature?.trim();
    const joinedErrors = observedErrors.map((e) => e.message).join("\n");
    const reproduced = expectedSig ? joinedErrors.includes(expectedSig) : false;

    let status: ReplayJobResponse["status"];
    let divergenceSummary: string | null = null;
    if (blockedError !== null) {
      status = "blocked";
      divergenceSummary = (blockedError as ReplayBlockedError).message.slice(0, 500);
    } else if (timedOut) {
      status = "timed_out";
      divergenceSummary = "Replay exceeded step or overall timeout before finishing.";
    } else if (failedStepMsg !== null) {
      status = "failed";
      divergenceSummary = `Replay step failed: ${failedStepMsg}`;
    } else if (expectedSig && !reproduced) {
      status = "diverged";
      divergenceSummary =
        `All steps executed, but expected error signature '${expectedSig}' was not observed. ` +
        "State, inputs, feature flags, or backend responses may differ from the original session.";
    } else {
      status = "completed";
    }

    if (status !== "completed" || reproduced) {
      try {
        const buf = await page.screenshot({ type: "png", fullPage: false, timeout: 3000 });
        if (buf.length <= MAX_SCREENSHOT_BYTES) {
          screenshotB64 = buf.toString("base64");
        }
      } catch {
        // Ignore screenshot capture failure if page crashed or never loaded.
      }
    }

    return {
      run_id: job.run_id,
      status,
      reproduced_expected_error: reproduced,
      observed_errors: observedErrors,
      divergence_summary: divergenceSummary,
      steps: stepResults,
      screenshot_b64: screenshotB64,
    };
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
