import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executeReplayJob } from "../src/executor.js";
import { assertUrlAllowed, isForbiddenIp, ReplayBlockedError } from "../src/ssrf.js";

describe("isForbiddenIp", () => {
  it("always blocks metadata, link-local, private RFC1918, CGNAT, multicast, unspecified, and IPv4-mapped IPv6", () => {
    const alwaysBlocked = [
      "169.254.169.254",
      "169.254.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.10",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "240.0.0.1",
      "::",
      "fe80::1",
      "fc00::1",
      "fd00:ec2::254",
      "::ffff:169.254.169.254",
      "::ffff:10.0.0.5",
      "::ffff:192.168.0.1",
    ];
    for (const ip of alwaysBlocked) {
      expect(isForbiddenIp(ip, true), `expected ${ip} to be blocked even with allowLoopback`).toBe(true);
      expect(isForbiddenIp(ip, false), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it("blocks loopback unless explicitly opted in", () => {
    expect(isForbiddenIp("127.0.0.1", false)).toBe(true);
    expect(isForbiddenIp("::1", false)).toBe(true);
    expect(isForbiddenIp("::ffff:127.0.0.1", false)).toBe(true);
    expect(isForbiddenIp("127.0.0.1", true)).toBe(false);
    expect(isForbiddenIp("::1", true)).toBe(false);
  });

  it("allows normal public IPs", () => {
    expect(isForbiddenIp("93.184.216.34", false)).toBe(false);
    expect(isForbiddenIp("2606:2800:220:1:248:1893:25c8:1946", false)).toBe(false);
  });
});

describe("assertUrlAllowed", () => {
  const policy = {
    allowedHosts: new Set(["staging.example.com", "127.0.0.1"]),
    allowLoopbackHosts: new Set(["127.0.0.1"]),
  };

  it("blocks disallowed schemes, embedded credentials, and non-allowlisted hosts", async () => {
    await expect(assertUrlAllowed("file:///etc/passwd", policy)).rejects.toThrow(ReplayBlockedError);
    await expect(assertUrlAllowed("javascript:alert(1)", policy)).rejects.toThrow(ReplayBlockedError);
    await expect(
      assertUrlAllowed("https://user:pass@staging.example.com/", policy),
    ).rejects.toThrow(ReplayBlockedError);
    await expect(
      assertUrlAllowed("https://staging.example.com.evil.com/", policy),
    ).rejects.toThrow(ReplayBlockedError);
  });

  it("blocks hostnames whose DNS resolves to private or metadata IPs", async () => {
    await expect(
      assertUrlAllowed("https://staging.example.com/", policy, async () => [
        { address: "169.254.169.254" },
      ]),
    ).rejects.toThrow(ReplayBlockedError);
    await expect(
      assertUrlAllowed("https://staging.example.com/", policy, async () => [
        { address: "93.184.216.34" },
        { address: "10.0.0.42" },
      ]),
    ).rejects.toThrow(ReplayBlockedError);
  });
});

describe("executeReplayJob (live Chromium with local fixture server)", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/redirect-meta") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
        return;
      }
      if (req.url === "/buggy") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`
          <html><body>
            <button id="boom" onclick="throw new TypeError('Coupon discount missing')">Apply</button>
          </body></html>
        `);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<html><body><button id="ok">Healthy Page</button></body></html>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it("reproduces an expected pageerror and captures a PNG screenshot", async () => {
    const res = await executeReplayJob({
      run_id: "test-happy",
      base_url: baseUrl,
      allowed_hosts: ["127.0.0.1"],
      allow_loopback_hosts: ["127.0.0.1"],
      steps: [
        { step_no: 1, action: "navigate", target: "/buggy" },
        { step_no: 2, action: "click", target: "#boom" },
      ],
      expected_error_signature: "Coupon discount missing",
      timeout_ms: 15000,
    });
    expect(res.status).toBe("completed");
    expect(res.reproduced_expected_error).toBe(true);
    expect(res.steps.every((s) => s.status === "passed")).toBe(true);
    expect(res.screenshot_b64).toBeTruthy();
  }, 20000);

  it("reports diverged honestly when expected signature is not observed", async () => {
    const res = await executeReplayJob({
      run_id: "test-diverge",
      base_url: baseUrl,
      allowed_hosts: ["127.0.0.1"],
      allow_loopback_hosts: ["127.0.0.1"],
      steps: [{ step_no: 1, action: "navigate", target: "/healthy" }],
      expected_error_signature: "NonExistentBoom",
      timeout_ms: 15000,
    });
    expect(res.status).toBe("diverged");
    expect(res.reproduced_expected_error).toBe(false);
    expect(res.divergence_summary).toContain("NonExistentBoom");
  }, 20000);

  it("blocks a 302 redirect to cloud metadata IP 169.254.169.254", async () => {
    const res = await executeReplayJob({
      run_id: "test-ssrf-redirect",
      base_url: baseUrl,
      allowed_hosts: ["127.0.0.1"],
      allow_loopback_hosts: ["127.0.0.1"],
      steps: [{ step_no: 1, action: "navigate", target: "/redirect-meta" }],
      timeout_ms: 15000,
    });
    expect(res.status).toBe("blocked");
    expect(res.observed_errors.some((e) => e.kind === "blocked")).toBe(true);
  }, 20000);
});
