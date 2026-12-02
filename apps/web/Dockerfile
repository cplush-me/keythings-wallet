# syntax=docker/dockerfile:1

FROM oven/bun:1.3.4-alpine AS builder
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json bun.lock ./
COPY apps/web/package.json ./apps/web/package.json
COPY packages/brand/package.json ./packages/brand/package.json
COPY packages/extension-ui/package.json ./packages/extension-ui/package.json
COPY packages/wallet-core/package.json ./packages/wallet-core/package.json

RUN bun install --frozen-lockfile --ignore-scripts

COPY packages/brand ./packages/brand
COPY apps/web ./apps/web

ENV NEXT_TELEMETRY_DISABLED=1
RUN cd apps/web && bun run build

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/out /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
