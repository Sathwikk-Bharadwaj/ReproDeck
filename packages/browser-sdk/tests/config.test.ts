import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAPTURE_CONFIG,
  DEFAULT_PRIVACY_CONFIG,
  PAYLOAD_SCHEMA_VERSION,
  SDK_VERSION,
  resolveConfig,
} from "../src/index.js";

describe("@reprodeck/browser foundation config", () => {
  it("exports version and privacy-first defaults", () => {
    expect(SDK_VERSION).toBe("0.1.0");
    expect(PAYLOAD_SCHEMA_VERSION).toBe(1);
    expect(DEFAULT_CAPTURE_CONFIG.clicks).toBe(false);
    expect(DEFAULT_CAPTURE_CONFIG.consoleErrors).toBe(true);
    expect(DEFAULT_PRIVACY_CONFIG.maskAllInputs).toBe(true);
    expect(DEFAULT_PRIVACY_CONFIG.captureText).toBe(false);
    expect(DEFAULT_PRIVACY_CONFIG.stripQueryParams).toBe(true);
    expect(DEFAULT_PRIVACY_CONFIG.stripFragments).toBe(true);
    expect(DEFAULT_PRIVACY_CONFIG.blockSelectors).toContain("[data-private]");
    expect(DEFAULT_PRIVACY_CONFIG.blockSelectors).toContain("input[type='password']");
  });

  it("normalizes trailing slashes and preserves defaults", () => {
    const cfg = resolveConfig({
      projectKey: "rdk_test_123",
      endpoint: "http://localhost:8000/",
      environment: "staging",
    });
    expect(cfg.endpoint).toBe("http://localhost:8000");
    expect(cfg.environment).toBe("staging");
    expect(cfg.capture.clicks).toBe(false);
    expect(cfg.transport.maxKeepaliveBytes).toBeLessThanOrEqual(64 * 1024);
  });

  it("rejects empty projectKey or endpoint", () => {
    expect(() => resolveConfig({ projectKey: "  ", endpoint: "http://localhost:8000" })).toThrow();
    expect(() => resolveConfig({ projectKey: "rdk_1", endpoint: "" })).toThrow();
  });
});
