import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { executeReplayJob, type ReplayJobRequest } from "./executor.js";

const HOST = process.env.REPLAY_WORKER_HOST ?? "127.0.0.1";
const PORT = Number(process.env.REPLAY_WORKER_PORT ?? process.env.PORT ?? 8090);
const APP_ENV = (process.env.APP_ENV ?? "development").toLowerCase();
const WORKER_TOKEN =
  process.env.REPLAY_WORKER_TOKEN ??
  (APP_ENV === "production" || APP_ENV === "staging"
    ? ""
    : "dev-only-replay-worker-token-min-32-chars");
const MAX_BODY_BYTES = 64 * 1024;
const MAX_CONCURRENT = 2;

if (!WORKER_TOKEN || WORKER_TOKEN.length < 32) {
  console.error("REPLAY_WORKER_TOKEN must be set (>= 32 chars) before starting replay-worker.");
  process.exit(1);
}

const tokenBytes = Buffer.from(WORKER_TOKEN, "utf-8");
let activeRuns = 0;

function isAuthorized(req: IncomingMessage): boolean {
  const header = req.headers["x-replay-worker-token"];
  if (typeof header !== "string") return false;
  const candidate = Buffer.from(header, "utf-8");
  if (candidate.length !== tokenBytes.length) return false;
  return timingSafeEqual(candidate, tokenBytes);
}

function sendJson(res: ServerResponse, code: number, body: unknown): void {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.writeHead(code);
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  const pathOnly = (req.url ?? "/").split("?")[0];
  if (req.method === "GET" && pathOnly === "/health") {
    sendJson(res, 200, { status: "ok", active_runs: activeRuns, max_concurrent: MAX_CONCURRENT });
    return;
  }

  if (req.method !== "POST" || pathOnly !== "/run") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  if (!isAuthorized(req)) {
    sendJson(res, 401, { error: "Unauthorized" });
    return;
  }

  if (activeRuns >= MAX_CONCURRENT) {
    sendJson(res, 429, { error: "Replay worker at capacity; retry shortly." });
    return;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      sendJson(res, 413, { error: "Payload too large" });
      return;
    }
    chunks.push(buf);
  }

  let job: ReplayJobRequest;
  try {
    job = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as ReplayJobRequest;
  } catch {
    sendJson(res, 400, { error: "Invalid JSON" });
    return;
  }

  if (!job?.run_id || !job?.base_url || !Array.isArray(job?.allowed_hosts) || !Array.isArray(job?.steps)) {
    sendJson(res, 422, { error: "Missing required replay job fields" });
    return;
  }

  activeRuns += 1;
  try {
    const result = await executeReplayJob(job);
    sendJson(res, 200, result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Replay worker execution error";
    sendJson(res, 500, { error: msg.slice(0, 300) });
  } finally {
    activeRuns -= 1;
  }
}).listen(PORT, HOST, () => {
  console.log(`ReproDeck replay-worker listening on http://${HOST}:${PORT}`);
});
