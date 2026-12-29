import { expect, test } from "@playwright/test";

const DASHBOARD_URL = "http://127.0.0.1:5173";
const SAMPLE_APP_URL = "http://127.0.0.1:5174";
const API_URL = "http://127.0.0.1:8000";

function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
}

test("Book §20.5 end-to-end acceptance: capture, privacy masking, capsule, and IDOR denial", async ({
  page,
  request,
}) => {
  const aliceEmail = `${uniqueId("alice")}@example.test`;
  const bobEmail = `${uniqueId("bob")}@example.test`;
  const password = "strong-e2e-password-123";

  // 1. Register Alice in dashboard
  await page.goto(`${DASHBOARD_URL}/register`);
  await page.getByLabel("Display name").fill("Alice E2E");
  await page.getByLabel("Email").fill(aliceEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("API + DB READY")).toBeVisible();

  // 2. Create project & issue once-only SDK write key
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: /New Project/i }).click();
  await page.getByLabel("Project name").fill("Checkout E2E");
  await page.getByLabel("Allowed origins (comma-separated)").fill(SAMPLE_APP_URL);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("link", { name: "Checkout E2E" })).toBeVisible();
  await page.getByRole("link", { name: "Checkout E2E" }).click();

  await page.getByRole("tab", { name: /SDK Keys/i }).click();
  await page.getByLabel("New write key label").fill("Sample App Key");
  await page.getByRole("button", { name: /Issue write key/i }).click();
  await expect(page.getByText("Copy your SDK write key now")).toBeVisible();

  const rawKey = (await page.locator("dialog code, [role='dialog'] code").innerText()).trim();
  expect(rawKey.startsWith("rdk_")).toBe(true);
  await page.getByRole("button", { name: "I have saved this key" }).click();

  // 3. Open sample app, start SDK, trigger privacy decoys + deterministic SAVE50 checkout bug
  await page.goto(SAMPLE_APP_URL);
  await page.getByLabel("ReproDeck project write key").fill(rawKey);
  await page.getByRole("button", { name: "Start SDK" }).click();
  await expect(page.getByText(/Active session: ses_/)).toBeVisible();

  // Privacy decoys (must NEVER appear in ReproDeck)
  await page.getByPlaceholder("Type a fake password here").fill("SUPER_SECRET_PW_999");
  await page.getByRole("button", { name: /DECOY_URL_SECRET/i }).click();
  await page.getByRole("button", { name: "Clicks here must be dropped" }).click();

  // Checkout bug flow
  await page.getByRole("button", { name: /Add to cart/i }).click();
  await expect(page.getByText(/Added 1x Mechanical Keyboard/i)).toBeVisible();
  await page.getByRole("button", { name: "Apply coupon" }).click();
  await expect(page.getByText(/Coupon application crashed/i)).toBeVisible();

  // Flush queued events deterministically before leaving sample app
  await page.getByRole("button", { name: "Flush now" }).click();
  await page.waitForTimeout(800);

  // 4. Inspect session timeline in Dashboard
  await page.goto(`${DASHBOARD_URL}/sessions`);
  await expect(page.getByRole("link", { name: /^ses_/ }).first()).toBeVisible();
  await page.getByRole("link", { name: /^ses_/ }).first().click();

  await expect(page.getByText(/POST \/api\/cart\/coupon/)).toBeVisible();
  await expect(page.getByText(/NET 500/).first()).toBeVisible();
  await expect(page.getByText(/CONSOLE/).first()).toBeVisible();

  // 5. Privacy assertions via live API (Book §20.5 step 8)
  const sessionId = page.url().split("/sessions/")[1]?.split("?")[0] ?? "";
  expect(sessionId.length).toBeGreaterThan(10);
  const cookies = await page.context().cookies();
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const eventsResp = await request.get(`${API_URL}/api/v1/sessions/${sessionId}/events?limit=200`, {
    headers: { Cookie: cookieHeader },
  });
  expect(eventsResp.status()).toBe(200);
  const eventsJsonText = await eventsResp.text();

  for (const secret of [
    "SUPER_SECRET_PW_999",
    "DECOY_URL_SECRET",
    "card-4111",
    "DECOY_HEADER_SECRET_DO_NOT_LEAK",
    "blocked-private-btn",
  ]) {
    expect(eventsJsonText).not.toContain(secret);
  }

  // 6. Create Bug Capsule and inspect 3-pane detail screen
  await page.getByRole("button", { name: /Create Bug Capsule/i }).click();
  await page.getByLabel("Title").fill("Cart total incorrect after SAVE50");
  await page.getByRole("button", { name: "Create capsule" }).click();

  await expect(page.getByRole("heading", { name: "Cart total incorrect after SAVE50" })).toBeVisible();
  const capsuleId = page.url().split("/capsules/")[1]?.split("?")[0] ?? "";
  expect(capsuleId.length).toBeGreaterThan(10);

  await page.getByLabel("Note body").fill("Observed POST /api/cart/coupon returned HTTP 500.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Observed POST /api/cart/coupon returned HTTP 500.")).toBeVisible();

  // 6b. Controlled Replay tab: honest disclaimer, SSRF guard, .spec.ts export, live worker run
  await page.getByRole("tab", { name: "Controlled Replay" }).click();
  await expect(page.getByText(/not deterministic recreation/i)).toBeVisible();

  // Verify SSRF guard rejects cloud metadata endpoint at API layer
  const ssrfResp = await request.put(`${API_URL}/api/v1/capsules/${capsuleId}/replay-plan`, {
    headers: { Cookie: cookieHeader, Origin: DASHBOARD_URL },
    data: {
      base_url: "http://169.254.169.254",
      allowed_hosts: ["169.254.169.254"],
      steps: [{ action: "navigate", target: "/" }],
    },
  });
  expect(ssrfResp.status()).toBe(422);

  // Save valid local plan and verify downloadable .spec.ts export
  await page.getByLabel("Target base URL").fill(SAMPLE_APP_URL);
  await page.getByLabel("Allowed hosts (comma-separated)").fill("127.0.0.1");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByText("Saved plan")).toBeVisible();

  const exportResp = await request.get(`${API_URL}/api/v1/capsules/${capsuleId}/export/playwright`, {
    headers: { Cookie: cookieHeader },
  });
  expect(exportResp.status()).toBe(200);
  expect(exportResp.headers()["content-disposition"]).toContain("attachment;");
  expect(await exportResp.text()).toContain("not deterministic");

  // Run controlled replay live against isolated replay-worker + sample-app
  await page.getByRole("button", { name: "Run controlled replay" }).click();
  await expect(page.getByRole("heading", { name: /Replay Attempts \(1\)/ })).toBeVisible({
    timeout: 25_000,
  });
  await expect(page.getByText("Step Results")).toBeVisible();

  // 7. Sign out, register Bob, verify access to Alice's capsule is denied (404)
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: /Sign in to ReproDeck/i })).toBeVisible();

  await page.goto(`${DASHBOARD_URL}/register`);
  await page.getByLabel("Display name").fill("Bob Intruder");
  await page.getByLabel("Email").fill(bobEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto(`${DASHBOARD_URL}/capsules/${capsuleId}`);
  await expect(page.getByRole("alert")).toContainText(/not found/i);

  const bobCookies = await page.context().cookies();
  const bobCookieHeader = bobCookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const bobPlanResp = await request.get(`${API_URL}/api/v1/capsules/${capsuleId}/replay-plan`, {
    headers: { Cookie: bobCookieHeader },
  });
  expect(bobPlanResp.status()).toBe(404);
});
