FROM docker.io/library/golang:1.25-alpine@sha256:1ae0735f00daffa3aaf1363a5184c0d2dc55c78e3db4ec70241cdac97bf84b59 AS deposit-backend-builder

ARG DEPOSIT_BACKEND_REPO=https://github.com/ethstaker/deposit-backend.git
ARG DEPOSIT_BACKEND_COMMIT=046292822e75b5d74bdbfd873924ee769275c1a0

WORKDIR /src

RUN apk add --no-cache git ca-certificates \
    && git init \
    && git remote add origin "${DEPOSIT_BACKEND_REPO}" \
    && git fetch --depth 1 origin "${DEPOSIT_BACKEND_COMMIT}" \
    && git checkout --detach FETCH_HEAD \
    && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/deposit-backend .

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
    DATA_DIR=/data \
    DEPOSIT_BACKEND_BIN=/usr/local/bin/deposit-backend

WORKDIR /app

RUN apk add --no-cache ca-certificates

COPY --from=deposit-backend-builder /out/deposit-backend /usr/local/bin/deposit-backend
COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY server/index.js server/auth.js server/complete.js server/cache.js server/state.js server/depositBackend.js ./server/

RUN mkdir -p /data && chown node:node /data

USER node

EXPOSE 8080

CMD ["node", "server/index.js"]
