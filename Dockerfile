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
    FACTUFACILE_PORT=3001
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/data.ts ./src/data.ts
COPY src/types.ts ./src/types.ts
COPY src/lib/utils.ts ./src/lib/utils.ts
USER node
EXPOSE 3001
CMD ["npm", "run", "start"]
