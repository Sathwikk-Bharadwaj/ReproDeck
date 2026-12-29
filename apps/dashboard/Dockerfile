# Build dashboard with Vite inside pnpm workspace, then serve static assets via nginx.
FROM node:22-alpine AS builder
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate

WORKDIR /repo
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/browser-sdk/package.json ./packages/browser-sdk/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/replay-worker/package.json ./apps/replay-worker/
COPY apps/sample-app/package.json ./apps/sample-app/
COPY tests/e2e/package.json ./tests/e2e/

RUN pnpm install --frozen-lockfile --filter @reprodeck/dashboard...

COPY apps/dashboard ./apps/dashboard
COPY tests/fixtures ./tests/fixtures

ARG VITE_API_BASE_URL=http://127.0.0.1:8000
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN pnpm --filter @reprodeck/dashboard run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /repo/apps/dashboard/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
