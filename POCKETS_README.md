# Staker Console — Pockets Edition

This branch (`pockets`) packages [**Staker Console**](https://github.com/ethstaker/staker-console) as a self-hosted [**Pockets**](https://github.com/runpockets/pockets) app configured to run **fully locally with zero third-party providers** — removing Reown/WalletConnect Cloud, eliminating public RPC and beacon backend defaults, proxying execution JSON-RPC through your own local node, and persisting state and cache under `/data`.

> For original upstream project info and audit links, see [README.md](./README.md).

---

## Run in Pockets

Install [Pockets](https://github.com/runpockets/pockets), then add this Pocket using any of the following:

- **In Pockets UI:** **New pocket → GitHub** and select `thetoasteth/staker-console` (`pockets`)
- **Via Pockets CLI:**

  ```bash
  pockets add thetoasteth/staker-console
  ```

- **From a local clone:**

  ```bash
  pockets link .
  ```

  Configure your local endpoints under **Runtime variables**, then click **Build & start**.

---

## Runtime & Configuration

- **Single non-root container (`Containerfile`):** Multi-stage build compiling the Vite/React frontend and serving it with a dependency-free Node server (`server/index.js`) on `0.0.0.0:8080` with `GET /health`.
- **Persistent storage (`/data`):** Stores the offline wallet address preference (`state.json`) and a short-TTL read-through cache (`cache/`) for deposit-backend responses under `DATA_DIR` (default `/data`).
- **Self-contained:** Zero outbound `previewApis` declared and no third-party endpoints enabled by default.
- **Runtime variables** (injected dynamically via `/runtime-config.js` without rebuilding the container):

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_MAINNET_API_URL` | One network required | Self-hosted Mainnet [deposit-backend](https://github.com/ethstaker/deposit-backend) base URL (e.g. `http://host.docker.internal:8081/api`). |
| `MAINNET_RPC_URL` | Recommended | Local/self-hosted Mainnet execution client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/mainnet`. |
| `VITE_HOODI_API_URL` | One network required | Self-hosted Hoodi [deposit-backend](https://github.com/ethstaker/deposit-backend) base URL (e.g. `http://host.docker.internal:8081/api`). |
| `HOODI_RPC_URL` | Recommended | Local/self-hosted Hoodi execution client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/hoodi`. |
| `VITE_MAINNET_APP_URL` | No | Optional URL when Mainnet runs on a separate host/domain. |
| `VITE_HOODI_APP_URL` | No | Optional URL when Hoodi runs on a separate host/domain. |

---

## Local-Only Privacy & Architecture

- **No Reown / WalletConnect Cloud:** `@reown/appkit`, `@reown/appkit-adapter-wagmi`, and `@base-org/account` are completely removed. Wallet connectivity uses pure Wagmi v3 + Viem v2 with local EIP-6963 browser wallet discovery (Rabby, MetaMask, Frame, hardware wallets via browser extensions) and the built-in **Offline Wallet** flow.
- **Same-origin execution RPC proxy (`/rpc/mainnet`, `/rpc/hoodi`):** Routes balance queries, deposit/request simulations, fee queue reads, and offline transaction preparation/broadcasting through `server/index.js` to your own execution node (Geth, Nethermind, Besu, Reth) — avoiding CORS issues and keeping internal RPC URLs/tokens off the browser. Protected by same-origin CSRF checks, a 1 MiB body limit, and a strict Ethereum JSON-RPC method allowlist (rejecting `admin_*`, `debug_*`, `personal_*`, etc.).
- **Zero public RPC fallbacks:** Viem's built-in `mainnet` and `hoodi` chain definitions are overridden to point strictly to `/rpc/mainnet` and `/rpc/hoodi`. When `MAINNET_RPC_URL` / `HOODI_RPC_URL` is omitted, browser wallets fall back only to their own injected provider.
- **Strict Content-Security-Policy:** Served with `connect-src 'self'` and `frame-src 'none'`, self-hosted Roboto fonts, and no external CDN preconnects so the browser blocks any unintended third-party requests.
- **End-to-end transaction privacy tip:** When signing with a browser wallet extension, configure the extension's own network RPC to point at your local execution node — or use the **Offline Wallet** workflow and broadcast signed transactions directly from your node.

---

## Local Development, Testing & Docker

### Run server tests & Pockets validation

```bash
npm test
pockets validate
```

### Local Vite development

Create a `.env` file pointing at your local endpoints:

```env
VITE_MAINNET_API_URL=http://127.0.0.1:8081/api
VITE_MAINNET_RPC_URL=http://127.0.0.1:8545
VITE_HOODI_API_URL=http://127.0.0.1:8082/api
VITE_HOODI_RPC_URL=http://127.0.0.1:8546
```

Then run:

```bash
npm ci
npm run dev
```

### Build & run with Docker / Podman

```bash
docker build -f Containerfile -t staker-console .
docker run -p 8080:8080 \
  -e VITE_MAINNET_API_URL=http://host.docker.internal:8081/api \
  -e MAINNET_RPC_URL=http://host.docker.internal:8545 \
  staker-console
```

---

## Upstream Compatibility

This fork stays easy to merge with [ethstaker/staker-console](https://github.com/ethstaker/staker-console):

- **Core validator flows untouched** — deposit, top-up, upgrade, consolidation, withdrawal, builder, and offline signing logic remain aligned with upstream.
- **Upstream documentation linked clearly** — [README.md](./README.md) removes outdated Reown/AppKit setup steps and links directly to [ethstaker/staker-console](https://github.com/ethstaker/staker-console#readme) for upstream docs.
