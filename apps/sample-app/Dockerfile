# Builds @reprodeck/browser + sample-app and serves both static UI and deterministic mock cart API.
FROM node:22-alpine AS builder
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate

WORKDIR /repo
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/browser-sdk/package.json ./packages/browser-sdk/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/replay-worker/package.json ./apps/replay-worker/
COPY apps/sample-app/package.json ./apps/sample-app/
COPY tests/e2e/package.json ./tests/e2e/

RUN pnpm install --frozen-lockfile --filter @reprodeck/sample-app...

COPY packages/browser-sdk ./packages/browser-sdk
COPY apps/sample-app ./apps/sample-app

ARG VITE_REPRODECK_ENDPOINT=http://127.0.0.1:8000
ENV VITE_REPRODECK_ENDPOINT=$VITE_REPRODECK_ENDPOINT

RUN pnpm --filter @reprodeck/browser run build && pnpm --filter @reprodeck/sample-app run build

FROM node:22-alpine AS runtime
WORKDIR /app
COPY --from=builder /repo/apps/sample-app/dist ./dist
COPY apps/sample-app/server.mjs ./server.mjs
USER node
EXPOSE 5174
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -qO- http://127.0.0.1:5174/ >/dev/null || exit 1
CMD ["node", "server.mjs"]
