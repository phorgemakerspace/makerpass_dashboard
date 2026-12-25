FROM node:24-bookworm-slim AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json vite.config.js ./
COPY src/app.html ./src/
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/cleanup.js ./
RUN mkdir -p /data
ENV NODE_ENV=production DB_PATH=/data/makerpass.db PORT=3000
EXPOSE 3000
CMD ["node", "build/server.js"]
