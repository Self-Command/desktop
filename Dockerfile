# Self-hosted BiliMind Web: one Node 24 process serving the exported companion SPA and the /api/* host.
# Build: docker compose build (or docker build -t bilimind-web:local .).
# The image holds no secrets and no data: mount a volume at /data and pass BILIMIND_* environment variables.
# syntax=docker/dockerfile:1

# ---------- build: install the workspace, build the SPA (apiBase=/api) and bundle the host ----------
FROM node:24-bookworm-slim AS build
WORKDIR /src
ENV CI=true \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN npm install -g pnpm@10.18.1
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
RUN pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build

# ---------- runtime: the bundle, the built SPA and the ops scripts; nothing else ----------
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    BILIMIND_HOST=0.0.0.0 \
    BILIMIND_PORT=3000 \
    BILIMIND_DATA_DIR=/data \
    BILIMIND_SPA_DIR=/app/spa
RUN groupadd --system --gid 10001 bilimind \
    && useradd --system --uid 10001 --gid bilimind --no-create-home --home-dir /app --shell /usr/sbin/nologin bilimind \
    && mkdir -p /data /app/ops \
    && chown -R bilimind:bilimind /data /app
COPY --from=build /src/apps/web/dist/main.cjs /app/main.cjs
COPY --from=build /src/apps/companion/spa /app/spa
# Offline single-file course page: the built player template and its 3D object images (see apps/companion/overlay/shell/src/api/offline.ts).
COPY --from=build /src/skills/bilimind/templates/player.html /app/skills/bilimind/templates/player.html
COPY --from=build /src/skills/bilimind/assets /app/skills/bilimind/assets
COPY --from=build /src/deploy/scripts /app/ops
COPY --from=build /src/LICENSE /app/LICENSE
COPY --from=build /src/README.md /app/README.md
RUN chmod +x /app/ops/*.sh && chown -R bilimind:bilimind /app
USER bilimind
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.BILIMIND_PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["node", "/app/main.cjs"]
