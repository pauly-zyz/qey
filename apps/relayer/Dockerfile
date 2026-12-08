# QKEY relayer image. Build from the repository root:
#   docker build -f apps/relayer/Dockerfile -t qkey-relayer .
# The hot-wallet key is NOT baked into the image: mount it read-only and point
# RELAYER_PRIVATE_KEY_FILE at it (see docker-compose.example.yml).

FROM node:22-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY apps/relayer/package.json apps/relayer/
RUN pnpm install --frozen-lockfile --filter @qey/relayer... --ignore-scripts
COPY packages/sdk packages/sdk
COPY apps/relayer apps/relayer
RUN pnpm --filter @qey/sdk build && pnpm --filter @qey/relayer build \
  && pnpm --filter @qey/relayer deploy --prod --legacy /out

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    RELAYER_HOST=0.0.0.0 \
    RELAYER_PORT=8787 \
    RELAYER_DB_PATH=/data/relayer.sqlite
WORKDIR /app
COPY --from=build /out /app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.RELAYER_PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
