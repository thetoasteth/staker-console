/// <reference types="vite/client" />
/// <reference types="vite/types/importMeta.d.ts" />
declare const __COMMIT_HASH__: string;
declare const __LAST_UPDATE__: string;

interface StakerConsoleRuntimeConfig {
  readonly hoodiEnabled?: boolean;
  readonly mainnetEnabled?: boolean;
  readonly hoodiRpcEnabled?: boolean;
  readonly mainnetRpcEnabled?: boolean;
  readonly hoodiAppUrl?: string;
  readonly mainnetAppUrl?: string;
}

interface Window {
  __STAKER_CONSOLE_CONFIG__?: StakerConsoleRuntimeConfig;
}
