# Isolated Playwright replay worker (no database access, non-root pwuser).
FROM mcr.microsoft.com/playwright:v1.66.1-noble AS builder

WORKDIR /repo
RUN npm install -g pnpm@12.31.0

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/browser-sdk/package.json ./packages/browser-sdk/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/replay-worker/package.json ./apps/replay-worker/
COPY apps/sample-app/package.json ./apps/sample-app/
COPY tests/e2e/package.json ./tests/e2e/

RUN pnpm install --frozen-lockfile --filter @reprodeck/replay-worker...
COPY apps/replay-worker ./apps/replay-worker
RUN pnpm --filter @reprodeck/replay-worker run build

FROM mcr.microsoft.com/playwright:v1.66.1-noble AS runtime
# Preserve workspace directory depth so pnpm virtual-store relative symlinks resolve cleanly.
WORKDIR /repo
ENV NODE_ENV=production \
    REPLAY_WORKER_HOST=0.0.0.0 \
    REPLAY_WORKER_PORT=8090 \
    REPLAY_NO_SANDBOX=true

COPY --from=builder /repo/node_modules ./node_modules
COPY --from=builder /repo/apps/replay-worker/dist ./apps/replay-worker/dist
COPY --from=builder /repo/apps/replay-worker/package.json ./apps/replay-worker/package.json
COPY --from=builder /repo/apps/replay-worker/node_modules ./apps/replay-worker/node_modules

WORKDIR /repo/apps/replay-worker
USER pwuser
EXPOSE 8090
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8090/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
