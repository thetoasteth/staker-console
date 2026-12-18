> [!NOTE]
> **Pockets Edition (`pockets`)** — This fork packages **Staker Console** for [Pockets](https://github.com/runpockets/pockets) to run **fully locally against your own Ethereum Beacon & Execution nodes with zero third-party providers** (Reown/WalletConnect Cloud removed, bundled `ethstaker/deposit-backend` on loopback, local EIP-6963 browser wallets + Offline Wallet flow, same-origin `/rpc/*` proxy, server-side `/data` persistence & caching, and a strict `connect-src 'self'` CSP).
>
> **Run in Pockets:** Use **New pocket → GitHub** (`thetoasteth/staker-console`), run `pockets add thetoasteth/staker-console`, or clone and run `pockets link .`.
>
> **Full details:** See [POCKETS_README.md](./POCKETS_README.md) (runtime variables, bundled `deposit-backend`, local-only privacy architecture, and Docker/testing guide).

---

# Staker Console

A web-based application for managing Ethereum validators, allowing users to deposit, top-up, upgrade, consolidate, withdraw, and exit validators through an intuitive interface.

This is a local-only [Pockets](https://github.com/runpockets/pockets) fork of [ethstaker/staker-console](https://github.com/ethstaker/staker-console). Upstream Staker Console completed a security audit through Sigma Prime in August 2026 ([audit report](https://github.com/sigp/public-audits/blob/master/reports/ethstaker/Sigma_Prime_EthStaker_Staker_Console_v2_Security_Assessment_Report_v2_0.pdf)).

## What's Different in Pockets Edition

- **Zero third-party providers:** Removes Reown/WalletConnect Cloud, public RPC fallbacks, external font CDNs, and default third-party beacon backends.
- **Bundled `deposit-backend`:** Compiles and ships [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) inside the container—just set your Beacon Node REST API URL (`MAINNET_BEACON_URL` / `HOODI_BEACON_URL`) and it runs automatically on `127.0.0.1` (or override with `VITE_*_API_URL` if you already run it externally).
- **Local wallets only:** Uses EIP-6963 browser wallet discovery (Rabby, MetaMask, Frame, etc.) alongside the built-in **Offline Wallet** signing flow.
- **Same-origin execution RPC proxy:** Routes simulations, fee reads, and offline broadcasts through `/rpc/mainnet` and `/rpc/hoodi` to your own execution client with a strict JSON-RPC method allowlist.
- **Strict local-only CSP & `/data` storage:** Enforces `connect-src 'self'` and persists offline wallet preferences and short-TTL beacon API cache under `DATA_DIR` (`/data`).

## Run in Pockets

1. Install [Pockets](https://github.com/runpockets/pockets).
2. Add this Pocket via **New pocket → GitHub** (`thetoasteth/staker-console`), `pockets add thetoasteth/staker-console`, or `pockets link .` from a local clone.
3. Set the required `CONSOLE_PASSWORD` secret in **Runtime variables**. Use a unique random password of at least 8 characters, including when upgrading an existing Pocket.
4. For the bundled Mainnet backend, set **Resources → Memory limit** to **at least 2 GiB**. Restart the Pocket after changing the limit.
5. Configure your local Beacon Node REST API URL (`MAINNET_BEACON_URL` / `HOODI_BEACON_URL`) and Execution RPC URL (`MAINNET_RPC_URL` / `HOODI_RPC_URL`) under **Runtime variables**, then click **Build & start**. Offline signing requires the execution RPC.
6. Enter the password on the lock screen. No username is required. Keep the console on loopback. Use HTTPS for any access across a network.

Use **Dashboard → Manage wallets** to save withdrawal addresses and labels. Select **All wallets** for a combined, read-only view. To transact, select one address and connect the matching wallet.

New deposits check the selected validator public keys and any indexed pending deposits before signing. If confirmation fails after submission, use **Check status** and save the transaction hash before closing. Builder actions require an external backend with builder support.

See **[POCKETS_README.md](./POCKETS_README.md)** for the full runtime variable reference, privacy architecture, local development, testing, and Docker instructions.

## Upstream Project

For original upstream documentation, Reown AppKit setup, and contributing guidelines, see [ethstaker/staker-console](https://github.com/ethstaker/staker-console#readme).

## License

Staker Console is licensed under the **GNU General Public License v3.0** (GPL-3.0); see [LICENSE](./LICENSE) or https://www.gnu.org/licenses/gpl-3.0.en.html. The bundled [ethstaker/deposit-backend](https://github.com/ethstaker/deposit-backend) binary is licensed under AGPL-3.0.
