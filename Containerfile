FROM docker.io/library/node:26 AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN HUSKY=0 npm ci

COPY index.html tsconfig.json tsconfig.node.json tailwind.config.js vite.config.ts ./
COPY public ./public
COPY src ./src

RUN npm run build

FROM docker.io/library/node:26-alpine

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data

WORKDIR /app

COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY server/index.js server/cache.js server/state.js ./server/

RUN mkdir -p /data && chown -R node:node /app /data

USER node

EXPOSE 8080

CMD ["node", "server/index.js"]
