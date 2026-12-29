import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sensitiveFixtures from "../../../tests/fixtures/sensitive-redaction-cases.json";
import {
  DEFAULT_PRIVACY_CONFIG,
  ReproDeck,
  resolveConfig,
} from "../src/index.js";
import {
  describeUnknownError,
  matchSafeClickTarget,
  sanitizeText,
  sanitizeUrl,
} from "../src/privacy/sanitize.js";
import { SessionManager } from "../src/session/manager.js";

describe("SessionManager", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("persists sessionId and monotonic sequence across reloads", () => {
    const cfg = resolveConfig({
      projectKey: "rdk_test_1",
      endpoint: "http://localhost:8000",
    }).session;
    const mgr1 = new SessionManager(cfg);
    const first = mgr1.nextSequence(1_000);
    const second = mgr1.nextSequence(2_000);

    // Simulate reload in the same browser tab
    const mgr2 = new SessionManager(cfg);
    const third = mgr2.nextSequence(3_000);

    expect(first.sessionId).toMatch(/^ses_/);
    expect(second.sessionId).toBe(first.sessionId);
    expect(third.sessionId).toBe(first.sessionId);
    expect([first.sequenceNo, second.sequenceNo, third.sequenceNo]).toEqual([1, 2, 3]);
  });

  it("rolls over session when inactivity timeout expires", () => {
    const cfg = resolveConfig({
      projectKey: "rdk_test_1",
      endpoint: "http://localhost:8000",
      session: { inactivityTimeoutMs: 1000 },
    }).session;
    const mgr = new SessionManager(cfg);
    const a = mgr.nextSequence(1_000);
    const b = mgr.nextSequence(5_000);
    expect(b.sessionId).not.toBe(a.sessionId);
    expect(b.sequenceNo).toBe(1);
  });

  it("falls back to memory when sessionStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Denied");
    });
    const cfg = resolveConfig({
      projectKey: "rdk_test_1",
      endpoint: "http://localhost:8000",
    }).session;
    const mgr = new SessionManager(cfg);
    expect(mgr.nextSequence(1_000).sequenceNo).toBe(1);
    expect(mgr.nextSequence(2_000).sequenceNo).toBe(2);
    vi.restoreAllMocks();
  });
});

describe("Privacy sanitizer & redaction", () => {
  it("matches shared URL and message redaction fixtures", () => {
    for (const c of sensitiveFixtures.url_redaction) {
      expect(sanitizeUrl(c.input, DEFAULT_PRIVACY_CONFIG)).toBe(c.expected);
    }
    for (const c of sensitiveFixtures.message_redaction) {
      const result = sanitizeText(c.input);
      expect(result.redacted).toBe(true);
      for (const secret of c.must_not_contain) {
        expect(result.value).not.toContain(secret);
      }
    }
  });

  it("never serializes arbitrary non-Error objects blindly", () => {
    const circular: Record<string, unknown> = { password: "secret" };
    circular.self = circular;
    const described = describeUnknownError(circular);
    expect(described.message).not.toContain("secret");
    expect(described.errorType).toBe("NonErrorObject");
  });

  it("blocks inputs, [data-private], and .sensitive elements on click matching", () => {
    document.body.innerHTML = `
      <div data-private>
        <button data-repro-id="secret-btn">Secret text</button>
      </div>
      <input type="password" data-repro-id="pw-field" value="hunter2" />
      <button data-repro-id="apply-coupon">Apply SAVE50</button>
    `;
    const secretBtn = document.querySelector("[data-repro-id='secret-btn']");
    const pwField = document.querySelector("[data-repro-id='pw-field']");
    const safeBtn = document.querySelector("[data-repro-id='apply-coupon']");

    expect(matchSafeClickTarget(secretBtn, ["[data-repro-id]"], DEFAULT_PRIVACY_CONFIG)).toBeNull();
    expect(matchSafeClickTarget(pwField, ["[data-repro-id]"], DEFAULT_PRIVACY_CONFIG)).toBeNull();

    const matched = matchSafeClickTarget(safeBtn, ["[data-repro-id]"], DEFAULT_PRIVACY_CONFIG);
    expect(matched).toEqual({
      selector: "[data-repro-id='apply-coupon']",
      elementId: "apply-coupon",
      tagName: "button",
    });
    expect(JSON.stringify(matched)).not.toContain("Apply SAVE50");
  });
});

describe("ReproDeck collectors & resilient BatchQueue", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("captures route, opt-in click, sanitized error, and metadata-only fetch without self-recursion", async () => {
    const sentPayloads: Array<{ session_id: string; events: Array<Record<string, unknown>> }> = [];
    const transportFetch = vi.fn(async (_url: string, init: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ accepted: 1 }), { status: 200 });
    });

    // Mock host app fetch returning 500 with sensitive headers
    const hostFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ secretBody: "DO_NOT_CAPTURE" }), {
        status: 500,
        headers: { "X-Request-ID": "req_cpn_500" },
      });
    });
    vi.stubGlobal("fetch", hostFetch);

    window.history.replaceState({}, "", "/product?token=SUPER_SECRET#frag");

    const sdk = new ReproDeck(
      {
        projectKey: "rdk_live_demo",
        endpoint: "http://localhost:8000",
        environment: "staging",
        capture: {
          pageViews: true,
          routeChanges: true,
          clicks: true,
          consoleErrors: true,
          networkMetadata: true,
        },
        transport: { flushIntervalMs: 60_000 },
      },
      { fetchImpl: transportFetch },
    );
    sdk.start();

    window.history.pushState({}, "", "/checkout?token=ANOTHER_SECRET");
    document.body.innerHTML = `<button data-repro-id="apply-coupon">Apply</button>`;
    document.querySelector("button")?.click();

    await window.fetch("/api/cart/coupon?code=SECRET", {
      method: "POST",
      headers: { Authorization: "Bearer MY_JWT_SECRET" },
      body: JSON.stringify({ card: "4111-1111" }),
    });

    // Verify self-ingestion URL is ignored by network collector
    await window.fetch("http://localhost:8000/api/v1/ingest/events", { method: "POST" });

    console.error(new TypeError("Failed with password=topSecret123"));

    await sdk.flush();
    await sdk.shutdown();

    const allEvents = sentPayloads.flatMap((p) => p.events);
    const types = allEvents.map((e) => e.event_type);
    expect(types).toEqual([
      "page.view",
      "route.change",
      "interaction.click",
      "network.completed",
      "console.error",
    ]);

    const serialized = JSON.stringify(sentPayloads);
    for (const secret of [
      "SUPER_SECRET",
      "ANOTHER_SECRET",
      "frag",
      "MY_JWT_SECRET",
      "4111-1111",
      "DO_NOT_CAPTURE",
      "topSecret123",
    ]) {
      expect(serialized).not.toContain(secret);
    }

    const netEvt = allEvents.find((e) => e.event_type === "network.completed");
    expect(netEvt?.data).toMatchObject({
      method: "POST",
      url: "/api/cart/coupon",
      status: 500,
      request_id: "req_cpn_500",
      transport: "fetch",
    });
  });

  it("stops retrying immediately on 401 and tracks dropped events when queue overflows", async () => {
    const transportFetch = vi.fn(async () => new Response("unauthorized", { status: 401 }));
    const sdk = new ReproDeck(
      {
        projectKey: "rdk_revoked",
        endpoint: "http://localhost:8000",
        capture: { pageViews: false, routeChanges: false, networkMetadata: false, clicks: true },
        transport: { maxQueueSize: 2, maxBatchSize: 50, flushIntervalMs: 60_000, maxRetries: 3 },
      },
      { fetchImpl: transportFetch },
    );
    sdk.start();

    document.body.innerHTML = `<button data-repro-id="b">B</button>`;
    const btn = document.querySelector("button")!;
    btn.click();
    btn.click();
    btn.click();
    expect(sdk.getQueueSize()).toBe(2);
    expect(sdk.getDroppedEventsCount()).toBe(1);

    await sdk.flush();
    // 401 is permanent: must NOT retry
    expect(transportFetch).toHaveBeenCalledTimes(1);
    await sdk.shutdown();
  });

  it("retries transient 503 failures up to maxRetries and restores patched globals on shutdown", async () => {
    let calls = 0;
    const transportFetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("unavailable", { status: 503 });
      }
      return new Response(JSON.stringify({ accepted: 1 }), { status: 200 });
    });

    const origConsoleError = console.error;
    const origPushState = window.history.pushState;

    const sdk = new ReproDeck(
      {
        projectKey: "rdk_retry_ok",
        endpoint: "http://localhost:8000",
        capture: { pageViews: true, routeChanges: true, consoleErrors: true, networkMetadata: true },
        transport: {
          flushIntervalMs: 60_000,
          maxRetries: 2,
          baseRetryDelayMs: 1,
          maxRetryDelayMs: 5,
        },
      },
      { fetchImpl: transportFetch },
    );
    sdk.start();
    expect(console.error).not.toBe(origConsoleError);
    expect(window.history.pushState).not.toBe(origPushState);

    await sdk.flush();
    expect(calls).toBe(2);

    await sdk.shutdown();
    expect(console.error).toBe(origConsoleError);
    expect(window.history.pushState).toBe(origPushState);
  });
});
