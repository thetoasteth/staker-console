> [!NOTE]
> **Pockets Edition (`pockets`)** — A local-only [Pockets](https://github.com/runpockets/pockets) fork of [ethstaker/staker-console](https://github.com/ethstaker/staker-console) built to run against your own Ethereum Beacon and Execution nodes with zero third-party providers.
>
> **Run in Pockets:** Use **New pocket → GitHub** (`thetoasteth/staker-console`), run `pockets add thetoasteth/staker-console`, or clone and run `pockets link .`.
>
> **Full documentation:** See [POCKETS_README.md](./POCKETS_README.md) for runtime variables, multi-wallet usage, privacy architecture, troubleshooting, and local development/Docker instructions.

---

# Staker Console

A web-based application for managing Ethereum validators, allowing users to deposit, top-up, upgrade, consolidate, withdraw, and exit validators through an intuitive interface.

This is a local-only [Pockets](https://github.com/runpockets/pockets) fork of [ethstaker/staker-console](https://github.com/ethstaker/staker-console).

## What's Different in Pockets Edition

Compared to upstream `ethstaker/staker-console` (a static SPA using Reown/WalletConnect Cloud and external APIs), Pockets Edition replaces the static host with a self-contained local Node server and adds:

- **Zero third-party providers:** Removes Reown/WalletConnect Cloud, public RPC fallbacks, external font CDNs, and hosted beacon backend defaults.
- **Separate `deposit-backend` containers (GHCR):** Runs [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) (`v1.0.0`, multi-arch `amd64`/`arm64`) as dedicated Compose services (`deposit-backend-mainnet` with a 4 GiB memory limit and `deposit-backend-hoodi` with 512 MiB) on an internal Docker network. Just set `MAINNET_BEACON_URL` and/or `HOODI_BEACON_URL` (with optional `MAINNET_BEACON_API_KEY` / `HOODI_BEACON_API_KEY`), or override with `VITE_*_API_URL` to use an external instance. Includes builder API support out of the box.
- **Local wallets & offline signer switching:** Uses pure Wagmi + Viem with local EIP-6963 browser wallet discovery (Rabby, MetaMask, Frame, etc.) alongside the built-in **Offline Wallet** flow with quick switching between saved signer addresses.
- **Multi-wallet dashboard & labels:** Save up to 20 withdrawal addresses with custom labels, monitor them together in a read-only **All wallets** dashboard view, and select a single wallet when transacting.
- **Password lock & origin-bound sessions:** Adds a password lock screen (`CONSOLE_PASSWORD`), HttpOnly cookie + origin-bound key sessions, brute-force throttling, and a **Lock console** button that locks all tabs on the same origin.
- **Same-origin execution RPC proxy:** Routes balance reads, simulations, fee checks, and offline broadcasts through `/rpc/mainnet` and `/rpc/hoodi` to your own execution client with CSRF checks and a strict JSON-RPC method allowlist.
- **Hardened transaction & deposit checks:** Adds uncached pre-signing deposit availability and pending-deposit checks (repeated before offline broadcast), **Check status** confirmation recovery, fee-spike guards on single withdrawals and consolidations, and stricter account/network verification.
- **Strict local-only CSP, `/data` storage & diagnostics:** Enforces `connect-src 'self'` with self-hosted fonts, persists saved wallets, labels, offline wallet preferences, and a short-TTL beacon API cache under `DATA_DIR` (`/data`), and surfaces per-wallet lookup errors with redacted proxy logs.

## Run in Pockets

For an existing installation, [back up and update the same Pocket](./POCKETS_README.md#upgrading-from-a-single-container) to retain saved wallets.

1. Install [Pockets](https://github.com/runpockets/pockets).
2. Add this Pocket via **New pocket → GitHub** and select the `pockets` branch of `thetoasteth/staker-console`. Alternatively, run `pockets link .` from a local checkout of that branch.
3. Set `CONSOLE_PASSWORD` under **Runtime variables** to a unique random password of at least 8 characters.
4. Configure your Beacon Node REST API URL (`MAINNET_BEACON_URL` or `HOODI_BEACON_URL`), its optional API key and your execution RPC URL (`MAINNET_RPC_URL` or `HOODI_RPC_URL`). Offline signing requires the execution RPC. The companion backend also needs full beacon state access at `/eth/v2/debug/beacon/states/{slot}`.
5. Check the [service memory limits](./POCKETS_README.md#memory-and-beacon-node-requirements) and click **Build & start**.
6. Unlock the console with your password. The username field is prefilled as `staker` for browser password managers. Keep the console on loopback and use HTTPS for network access.

Use **Dashboard → Manage wallets** to save withdrawal addresses and labels. Select **All wallets** for a combined, read-only view, or choose a single wallet to transact.

See **[POCKETS_README.md](./POCKETS_README.md)** for the full runtime variable reference, privacy architecture, troubleshooting, local development, testing, and Docker instructions.

## Upstream Project

For original upstream documentation, Reown AppKit setup, and contributing guidelines, see [ethstaker/staker-console](https://github.com/ethstaker/staker-console#readme).

## License

Staker Console is licensed under the **GNU General Public License v3.0** (GPL-3.0); see [LICENSE](./LICENSE) or https://www.gnu.org/licenses/gpl-3.0.en.html. The companion [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) container image is licensed under AGPL-3.0.
