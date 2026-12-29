import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Deterministic mock cart API so demos and E2E never depend on external services. */
function demoCartApiPlugin(): Plugin {
  let reqCounter = 0;

  return {
    name: "reprodeck-demo-cart-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/api/cart/")) {
          next();
          return;
        }
        reqCounter += 1;
        const pathOnly = req.url.split("?")[0];
        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf-8");
        });
        req.on("end", () => {
          res.setHeader("Content-Type", "application/json");

          if (pathOnly === "/api/cart/items" && req.method === "POST") {
            res.setHeader("X-Request-ID", `req_cart_200_${reqCounter}`);
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, itemCount: 1, subtotal: 120 }));
            return;
          }

          if (pathOnly === "/api/cart/coupon" && req.method === "POST") {
            let code = "";
            try {
              code = String((JSON.parse(body || "{}") as { code?: string }).code ?? "")
                .trim()
                .toUpperCase();
            } catch {
              code = "";
            }
            if (code === "SAVE50") {
              res.setHeader("X-Request-ID", `req_cpn_500_${reqCounter}`);
              res.statusCode = 500;
              res.end(JSON.stringify({ error: "Coupon calculation failed on server." }));
              return;
            }
            if (code === "FIXED10") {
              res.setHeader("X-Request-ID", `req_cpn_200_${reqCounter}`);
              res.statusCode = 200;
              res.end(JSON.stringify({ discount: { discountAmount: 10 }, total: 110 }));
              return;
            }
            res.setHeader("X-Request-ID", `req_cpn_400_${reqCounter}`);
            res.statusCode = 400;
            res.end(JSON.stringify({ error: "Unknown coupon code. Try SAVE50 (bug) or FIXED10 (ok)." }));
            return;
          }

          if (pathOnly === "/api/cart/reset" && req.method === "POST") {
            res.setHeader("X-Request-ID", `req_reset_${reqCounter}`);
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true }));
            return;
          }

          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Not found" }));
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), demoCartApiPlugin()],
  server: {
    port: 5174,
    strictPort: true,
  },
});
