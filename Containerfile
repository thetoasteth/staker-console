FROM docker.io/library/golang:1.25-alpine AS deposit-backend-builder

ARG DEPOSIT_BACKEND_REPO=https://github.com/ethstaker/deposit-backend.git
ARG DEPOSIT_BACKEND_COMMIT=046292822e75b5d74bdbfd873924ee769275c1a0

WORKDIR /src

RUN apk add --no-cache git ca-certificates \
    && git init \
    && git remote add origin "${DEPOSIT_BACKEND_REPO}" \
    && git fetch --depth 1 origin "${DEPOSIT_BACKEND_COMMIT}" \
    && git checkout --detach FETCH_HEAD \
    && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/deposit-backend .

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
    DATA_DIR=/data \
    DEPOSIT_BACKEND_BIN=/usr/local/bin/deposit-backend

WORKDIR /app

RUN apk add --no-cache ca-certificates

COPY --from=deposit-backend-builder /out/deposit-backend /usr/local/bin/deposit-backend
COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY server/index.js server/cache.js server/state.js server/depositBackend.js ./server/

RUN mkdir -p /data && chown -R node:node /app /data

USER node

EXPOSE 8080

CMD ["node", "server/index.js"]
