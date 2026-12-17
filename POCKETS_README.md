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

For both new installations and upgrades, set **Runtime variables** before clicking **Build & start**. Set `CONSOLE_PASSWORD` to a unique random secret of at least 8 characters and configure the node endpoints for each network. Recheck saved endpoint values after the upgrade, as they are now secret variables.

Sign in with that password on the lock screen (no username required). Only the minimal `/health` check is public. Missing or short passwords leave the application unavailable. Sessions use an `HttpOnly; SameSite=Lax` cookie with a Lock button in the header to sign out. Keep the published port on loopback and use HTTPS for any network access. A reverse proxy must preserve the original Host and Cookie headers (and set `X-Forwarded-Proto: https`).

---

## Runtime & Configuration

- **Single non-root container (`Containerfile`):** Multi-stage build compiling [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) (pinned commit `046292822e75b5d74bdbfd873924ee769275c1a0`, Go static binary) and the Vite/React frontend, served by a dependency-free Node server (`server/index.js`) on `0.0.0.0:8080` with `GET /health`.
- **Tracked companion source (`sources.deposit-backend`):** Declared in `pocket.yaml` (`ethstaker/deposit-backend`, branch `master`, pinned commit passed via `--build-arg DEPOSIT_BACKEND_COMMIT`) so Pockets monitors upstream `deposit-backend` updates alongside this repository.
- **Automatic bundled `deposit-backend`:** When `MAINNET_BEACON_URL` and/or `HOODI_BEACON_URL` is set (and no external `VITE_*_API_URL` override is configured for that network), `server/index.js` automatically starts `deposit-backend` on loopback (`127.0.0.1:18081` for Mainnet, `127.0.0.1:18082` for Hoodi), restarts it with backoff on unexpected exit, and stops it cleanly on container shutdown.
- **Persistent storage (`/data`):** Stores the offline wallet address preference (`state.json`) and a short-TTL read-through cache (`cache/`) for deposit-backend responses under `DATA_DIR` (default `/data`).
- **Self-contained:** Zero outbound `previewApis` declared and no third-party endpoints enabled by default.
- The server reads secrets at runtime. Only enabled network flags, RPC availability and public app URLs reach the browser through `/runtime-config.js`. Keep credentials out of app URLs. The server ignores app URLs containing user information, queries or fragments.

| Variable | Required | Purpose |
| --- | --- | --- |
| `CONSOLE_PASSWORD` | Yes | Random password of at least 8 characters to unlock the console. |
| `MAINNET_BEACON_URL` | One network required (or `VITE_*_API_URL`) | Local/self-hosted Mainnet Beacon Node REST API URL (e.g. `http://host.docker.internal:5052`). Automatically starts the bundled `deposit-backend`. Supports comma-separated fallback URLs. |
| `MAINNET_RPC_URL` | Required for offline signing | Local/self-hosted Mainnet Execution Client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/mainnet`. |
| `HOODI_BEACON_URL` | One network required (or `VITE_*_API_URL`) | Local/self-hosted Hoodi Beacon Node REST API URL (e.g. `http://host.docker.internal:5052`). Automatically starts the bundled `deposit-backend`. Supports comma-separated fallback URLs. |
| `HOODI_RPC_URL` | Required for offline signing | Local/self-hosted Hoodi Execution Client JSON-RPC URL (e.g. `http://host.docker.internal:8545`), proxied same-origin at `/rpc/hoodi`. |
| `VITE_MAINNET_API_URL` | No | Optional override for an external self-hosted Mainnet `deposit-backend` URL (skips starting the bundled Mainnet `deposit-backend`). |
| `VITE_HOODI_API_URL` | No | Optional override for an external self-hosted Hoodi `deposit-backend` URL (skips starting the bundled Hoodi `deposit-backend`). |
| `VITE_MAINNET_APP_URL` | No | Optional URL when Mainnet runs on a separate host/domain. |
| `VITE_HOODI_APP_URL` | No | Optional URL when Hoodi runs on a separate host/domain. |

> **Mainnet memory note:** Indexing the full Mainnet validator set in memory inside `deposit-backend` can use ~1–2 GB of RAM during refreshes and takes a few seconds on initial startup. Hoodi uses substantially less memory.

---

## Local-Only Privacy & Architecture

- **No Reown / WalletConnect Cloud:** `@reown/appkit`, `@reown/appkit-adapter-wagmi`, and `@base-org/account` are completely removed. Wallet connectivity uses pure Wagmi v3 + Viem v2 with local EIP-6963 browser wallet discovery (Rabby, MetaMask, Frame, hardware wallets via browser extensions) and the built-in **Offline Wallet** flow.
- **Same-origin execution RPC proxy (`/rpc/mainnet`, `/rpc/hoodi`):** Routes balance queries, deposit/request simulations, fee queue reads, and offline transaction preparation/broadcasting through `server/index.js` to your own execution node (Geth, Nethermind, Besu, Reth) — avoiding CORS issues and keeping internal RPC URLs/tokens off the browser. Protected by same-origin CSRF checks, a 1 MiB body limit, and a strict Ethereum JSON-RPC method allowlist (rejecting `admin_*`, `debug_*`, `personal_*`, etc.).
- **Zero public RPC fallbacks:** Viem's built-in `mainnet` and `hoodi` chain definitions are overridden to point strictly to `/rpc/mainnet` and `/rpc/hoodi`. When `MAINNET_RPC_URL` / `HOODI_RPC_URL` is omitted, the active browser wallet can use its own provider on the selected network. Offline wallets require the local RPC and never use a browser wallet as a fallback.
- **Strict Content-Security-Policy:** Served with `connect-src 'self'`, `frame-src 'none'`, `'wasm-unsafe-eval'` (for local `@chainsafe/ssz` WebAssembly compilation only), self-hosted Roboto fonts, and no external CDN preconnects so the browser blocks any unintended third-party requests.
- **End-to-end transaction privacy tip:** When signing with a browser wallet extension, configure the extension's own network RPC to point at your local execution node — or use the **Offline Wallet** workflow and broadcast signed transactions directly from your node.

---

## Transaction checks

- The console verifies the connected wallet, account and execution network before sending a request. Configure the beacon backend and execution client for the same network and keep both synchronized.
- New deposits bypass the console cache to check each public key and look up pending deposits for each execution withdrawal address. The backend must return an empty HTTP 404 for an unknown key or address. Lookup failures block the request. Offline deposits repeat these checks before broadcast. A backend can lag behind new submissions, so check the wallet for earlier transactions too.
- If confirmation fails, **Check status** queries the existing submission. Save the hash before closing the dialog or changing wallets. Transaction progress is held in memory. Confirm the outcome before starting another request.
- Single withdrawals and consolidations stop if the fee rises above the reviewed amount. Review the new amount before trying again. Verify the entire offline transaction on the signing device.
- The bundled backend supports validators only. Builder controls require an active fork and a compatible external backend that returns a valid JSON array for `/v1/builders/{address}` and supports `/v1/builder/{pubkey}`.
- The proxy limits decoded responses to 4 MiB and concurrent API requests to 32. The cache keeps up to 32 memory entries and 128 disk entries. Expired entries cannot satisfy failed refreshes.

## Local Development, Testing & Docker

### Verification

Use Node.js 26. The server tests use temporary directories, ephemeral loopback ports and mock providers.

```bash
npm ci --ignore-scripts
npm test
npm run test:unit -- --run
npm run lint:check
npm run ts:check
npm run build
pockets validate
```

CI also checks npm advisories and runs `govulncheck` against the pinned Go backend revision.

### Local Vite development

Set `CONSOLE_PASSWORD` in the server process environment using a password manager. For a separately running local deposit-backend, create a private, untracked `.env` file with your server settings.

```env
DATA_DIR=./data
MAINNET_API_URL=http://127.0.0.1:8081/api
MAINNET_RPC_URL=http://127.0.0.1:8545
```

Run `node --env-file=.env server/index.js` in one terminal and `npm run dev` in another. Visit `http://127.0.0.1:3001/login` to unlock the console, then use `http://127.0.0.1:3001/`. The Vite development server proxies the login, API, RPC and runtime configuration to the Node server on loopback port 8080. Keep the development server private.

### Build & run with Docker / Podman

The default Dockerfile and Containerfile both serve the authenticated console on port 8080. Export `CONSOLE_PASSWORD` securely before running the container.

```bash
docker build -f Containerfile -t staker-console .
docker run -p 127.0.0.1:8080:8080 \
  -e CONSOLE_PASSWORD \
  -e MAINNET_BEACON_URL=http://host.docker.internal:5052 \
  -e MAINNET_RPC_URL=http://host.docker.internal:8545 \
  staker-console
```

---

## Upstream Compatibility & Licenses

This fork extends [ethstaker/staker-console](https://github.com/ethstaker/staker-console) with local authentication and additional checks for deposits, network selection, fees, offline signing and confirmation recovery.

Staker Console is licensed under GPL-3.0. The bundled [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) binary is licensed under AGPL-3.0 and runs as a separate loopback process.
