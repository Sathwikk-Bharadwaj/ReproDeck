// Minimal zero-dependency production static + deterministic demo cart API server for containers.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const PORT = Number(process.env.PORT ?? 5174);
const DIST_DIR = resolve(new URL("./dist", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

let reqCounter = 0;

createServer(async (req, res) => {
  const rawUrl = req.url ?? "/";
  const pathOnly = rawUrl.split("?")[0] ?? "/";

  if (pathOnly.startsWith("/api/cart/")) {
    reqCounter += 1;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString("utf-8");
    res.setHeader("Content-Type", "application/json");

    if (pathOnly === "/api/cart/items" && req.method === "POST") {
      res.setHeader("X-Request-ID", `req_cart_200_${reqCounter}`);
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true, itemCount: 1, subtotal: 120 }));
      return;
    }

    if (pathOnly === "/api/cart/coupon" && req.method === "POST") {
      let code = "";
      try {
        code = String(JSON.parse(rawBody || "{}").code ?? "").trim().toUpperCase();
      } catch {
        code = "";
      }
      if (code === "SAVE50") {
        res.setHeader("X-Request-ID", `req_cpn_500_${reqCounter}`);
        res.writeHead(500);
        res.end(JSON.stringify({ error: "Coupon calculation failed on server." }));
        return;
      }
      if (code === "FIXED10") {
        res.setHeader("X-Request-ID", `req_cpn_200_${reqCounter}`);
        res.writeHead(200);
        res.end(JSON.stringify({ discount: { discountAmount: 10 }, total: 110 }));
        return;
      }
      res.setHeader("X-Request-ID", `req_cpn_400_${reqCounter}`);
      res.writeHead(400);
      res.end(JSON.stringify({ error: "Unknown coupon code. Try SAVE50 or FIXED10." }));
      return;
    }

    if (pathOnly === "/api/cart/reset" && req.method === "POST") {
      res.setHeader("X-Request-ID", `req_reset_${reqCounter}`);
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }

  const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const filePath = resolve(DIST_DIR, relativePath);
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const data = await readFile(filePath);
    res.setHeader("Content-Type", MIME[extname(filePath)] ?? "application/octet-stream");
    res.writeHead(200);
    res.end(data);
  } catch {
    const indexHtml = await readFile(resolve(DIST_DIR, "index.html"));
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.writeHead(200);
    res.end(indexHtml);
  }
}).listen(PORT, "0.0.0.0", () => {
  console.log(`Sample app running on http://0.0.0.0:${PORT}`);
});
