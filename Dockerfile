FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    ALLOW_DEMO_MODE=false \
    FACTUFACILE_HOST=0.0.0.0 \
    FACTUFACILE_PORT=3001 \
    BACKUP_DIR=/backups
COPY package.json package-lock.json ./
RUN apk upgrade --no-cache \
    && npm ci --omit=dev \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm \
       /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm \
       /usr/local/bin/npx \
       /usr/local/bin/corepack \
    && mkdir -p /backups \
    && chown node:node /backups
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/data.ts ./src/data.ts
COPY src/types.ts ./src/types.ts
COPY src/lib/utils.ts ./src/lib/utils.ts
COPY src/lib/pdp.ts ./src/lib/pdp.ts
COPY src/lib/fiscal.ts ./src/lib/fiscal.ts
COPY src/lib/workspace.ts ./src/lib/workspace.ts
COPY src/lib/accounting.ts ./src/lib/accounting.ts
COPY src/lib/reminder-content.ts ./src/lib/reminder-content.ts
USER node
EXPOSE 3001
CMD ["node", "--import", "tsx", "server/index.ts"]
