# Changes

- Pocketize existing project
- Adapt Staker Console with non-root Containerfile, Node server on PORT with /health, DATA_DIR persistence, and Pocket runtime configuration
- Remove Reown Cloud and third-party defaults in favor of local browser wallets, same-origin execution RPC proxying, and strict local-only CSP
- Add Pockets Edition README banner linking to dedicated POCKETS_README.md while preserving upstream README
- Replace outdated upstream setup instructions in README.md with concise Pockets Edition overview linking to POCKETS_README.md
- Allow local WebAssembly compilation ('wasm-unsafe-eval') in CSP so @chainsafe/ssz loads cleanly
- Bundle ethstaker/deposit-backend in Containerfile and auto-supervise it on loopback when MAINNET_BEACON_URL or HOODI_BEACON_URL is set
- Harden transaction signing, deposit checks and console access with regression tests
- Lower the console password minimum to 8 characters
- Declare ethstaker/deposit-backend under sources in pocket.yaml for Pockets upstream tracking and buildArg injection
- Replace HTTP Basic Auth popup with a password-only login screen, HttpOnly session cookies, brute-force throttling, and header Lock button
- Isolate sessions by origin, lock all console tabs and restore Pockets compatibility
- Sync upstream fork-version builder detection and wallet connection initialization fixes
- Add labeled wallets and a combined dashboard, report upstream failures and document Mainnet memory needs
- Add Pockets Edition badge next to the Staker Console header title
- Sync upstream epoch-aware fork version check for builder support
