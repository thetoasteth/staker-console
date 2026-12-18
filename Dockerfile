FROM docker.io/library/node:26@sha256:dbb2466ce9312874d6fb2e7424c0b85a11ba3da17d1c322d0760c78c47d031ff AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY index.html tsconfig.json tsconfig.node.json tailwind.config.js vite.config.ts ./
COPY public ./public
COPY src ./src

RUN npm run build

FROM docker.io/library/node:26-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data

WORKDIR /app

RUN apk add --no-cache ca-certificates

COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY server/index.js server/auth.js server/complete.js server/cache.js server/state.js ./server/

RUN mkdir -p /data && chown node:node /data

USER node

EXPOSE 8080

CMD ["node", "server/index.js"]
