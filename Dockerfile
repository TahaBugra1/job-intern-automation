# The files that npm ci, which generates the Prisma client, and the migrations at start
# need. Without tsconfig.json the client's imports would end in .ts, and the compiled app
# could not start.
FROM node:22.24.0-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/tsconfig.json apps/api/
COPY apps/api/prisma apps/api/prisma
COPY apps/api/src/load-env.ts apps/api/src/

FROM base AS build
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build -w apps/api && npm run build -w apps/web && npm prune --omit=dev

FROM base
ENV NODE_ENV=production
# On 127.0.0.1 the app would only answer inside the container. compose.yaml keeps the
# published port on this computer.
ENV LISTEN_HOST=0.0.0.0
# The Prisma CLI would otherwise look for updates on the internet at every start.
ENV CHECKPOINT_DISABLE=1
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/dist apps/web/dist
WORKDIR /app/apps/api
USER node
# Applies the migrations that are missing and keeps the data. If one fails, the app does
# not start.
CMD ["sh", "-c", "../../node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
