# Staker Console — Pockets Edition

This branch (`pockets`) packages [**Staker Console**](https://github.com/ethstaker/staker-console) as a self-hosted [**Pockets**](https://github.com/runpockets/pockets) app configured to run **fully locally against your own Ethereum Beacon & Execution nodes with zero third-party providers** — bundling [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) on loopback, removing Reown/WalletConnect Cloud, eliminating public RPC and beacon backend defaults, proxying execution JSON-RPC through your own node, and persisting state and cache under `/data`.

> For a quick overview and upstream links, see [README.md](./README.md).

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

  Configure your local node endpoints under **Runtime variables**, then click **Build & start**.

---

## Runtime & Configuration

- **Single non-root container (`Containerfile`):** Multi-stage build compiling [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) (pinned commit `046292822e75b5d74bdbfd873924ee769275c1a0`, Go static binary) and the Vite/React frontend, served by a dependency-free Node server (`server/index.js`) on `0.0.0.0:8080` with `GET /health`.
- **Automatic bundled `deposit-backend`:** When `MAINNET_BEACON_URL` and/or `HOODI_BEACON_URL` is set (and no external `VITE_*_API_URL` override is configured for that network), `server/index.js` automatically starts `deposit-backend` on loopback (`127.0.0.1:18081` for Mainnet, `127.0.0.1:18082` for Hoodi), restarts it with backoff on unexpected exit, and stops it cleanly on container shutdown.
- **Persistent storage (`/data`):** Stores the offline wallet address preference (`state.json`) and a short-TTL read-through cache (`cache/`) for deposit-backend responses under `DATA_DIR` (default `/data`).
- **Self-contained:** Zero outbound `previewApis` declared and no third-party endpoints enabled by default.
- **Runtime variables** (injected dynamically via `/runtime-config.js` without rebuilding the container):

| Variable | Required | Purpose |
| --- | --- | --- |
| `MAINNET_BEACON_URL` | One network required (or `VITE_*_API_URL`) | Local/self-hosted Mainnet Beacon Node REST API URL (e.g. `http://host.docker.internal:5052`). Automatically starts the bundled `deposit-backend`. Supports comma-separated fallback URLs. |
| `MAINNET_RPC_URL` | Recommended | Local/self-hosted Mainnet Execution Client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/mainnet`. |
| `HOODI_BEACON_URL` | One network required (or `VITE_*_API_URL`) | Local/self-hosted Hoodi Beacon Node REST API URL (e.g. `http://host.docker.internal:5052`). Automatically starts the bundled `deposit-backend`. Supports comma-separated fallback URLs. |
| `HOODI_RPC_URL` | Recommended | Local/self-hosted Hoodi Execution Client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/hoodi`. |
| `VITE_MAINNET_API_URL` | No | Optional override for an external self-hosted Mainnet `deposit-backend` URL (skips starting the bundled Mainnet `deposit-backend`). |
| `VITE_HOODI_API_URL` | No | Optional override for an external self-hosted Hoodi `deposit-backend` URL (skips starting the bundled Hoodi `deposit-backend`). |
| `VITE_MAINNET_APP_URL` | No | Optional URL when Mainnet runs on a separate host/domain. |
| `VITE_HOODI_APP_URL` | No | Optional URL when Hoodi runs on a separate host/domain. |

> **Mainnet memory note:** Indexing the full Mainnet validator set in memory inside `deposit-backend` can use ~1–2 GB of RAM during refreshes and takes a few seconds on initial startup. Hoodi uses substantially less memory.

---

## Local-Only Privacy & Architecture

- **No Reown / WalletConnect Cloud:** `@reown/appkit`, `@reown/appkit-adapter-wagmi`, and `@base-org/account` are completely removed. Wallet connectivity uses pure Wagmi v3 + Viem v2 with local EIP-6963 browser wallet discovery (Rabby, MetaMask, Frame, hardware wallets via browser extensions) and the built-in **Offline Wallet** flow.
- **Same-origin execution RPC proxy (`/rpc/mainnet`, `/rpc/hoodi`):** Routes balance queries, deposit/request simulations, fee queue reads, and offline transaction preparation/broadcasting through `server/index.js` to your own execution node (Geth, Nethermind, Besu, Reth) — avoiding CORS issues and keeping internal RPC URLs/tokens off the browser. Protected by same-origin CSRF checks, a 1 MiB body limit, and a strict Ethereum JSON-RPC method allowlist (rejecting `admin_*`, `debug_*`, `personal_*`, etc.).
- **Zero public RPC fallbacks:** Viem's built-in `mainnet` and `hoodi` chain definitions are overridden to point strictly to `/rpc/mainnet` and `/rpc/hoodi`. When `MAINNET_RPC_URL` / `HOODI_RPC_URL` is omitted, browser wallets fall back only to their own injected provider.
- **Strict Content-Security-Policy:** Served with `connect-src 'self'`, `frame-src 'none'`, `'wasm-unsafe-eval'` (for local `@chainsafe/ssz` WebAssembly compilation only), self-hosted Roboto fonts, and no external CDN preconnects so the browser blocks any unintended third-party requests.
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
  -e MAINNET_BEACON_URL=http://host.docker.internal:5052 \
  -e MAINNET_RPC_URL=http://host.docker.internal:8545 \
  staker-console
```

---

## Upstream Compatibility & Licenses

- **Core validator flows untouched** — deposit, top-up, upgrade, consolidation, withdrawal, builder, and offline signing logic remain aligned with [ethstaker/staker-console](https://github.com/ethstaker/staker-console).
- **Upstream documentation linked clearly** — [README.md](./README.md) removes outdated Reown/AppKit setup steps and links directly to [ethstaker/staker-console](https://github.com/ethstaker/staker-console#readme) for upstream docs.
- **Licenses:** Staker Console is GPL-3.0; the bundled [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) binary is AGPL-3.0 and invoked as a separate loopback process.
