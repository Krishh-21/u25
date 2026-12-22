# syntax=docker/dockerfile:1
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS assets
RUN npm ci --include=dev --ignore-scripts --no-fund --no-audit
COPY tsconfig.json vite.config.ts ./
COPY shared ./shared
COPY web ./web
RUN npm run build

FROM base AS dependencies
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM base AS release
ENV NODE_ENV=production PORT=4173 FEATFOLK_DEMO=0 FEATFOLK_PROXY=container FEATFOLK_DB=/var/data/featfolk/members.sqlite
RUN install -d -m 0700 -o node -g node /var/data
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=assets /app/dist ./dist
COPY server ./server
COPY shared ./shared
USER 1000:1000
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/readyz',{signal:AbortSignal.timeout(3500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/index.ts"]
