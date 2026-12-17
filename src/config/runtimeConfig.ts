export interface RuntimeConfig {
  hoodiEnabled: boolean;
  mainnetEnabled: boolean;
  hoodiRpcEnabled: boolean;
  mainnetRpcEnabled: boolean;
  hoodiAppUrl: string;
  mainnetAppUrl: string;
}

const getInjectedConfig = () =>
  typeof window !== "undefined" ? window.__STAKER_CONSOLE_CONFIG__ : undefined;

export const getRuntimeConfig = (): RuntimeConfig => {
  const injected = getInjectedConfig();

  const hoodiAppUrl = (
    injected?.hoodiAppUrl ??
    import.meta.env.VITE_HOODI_APP_URL ??
    ""
  ).trim();

  const mainnetAppUrl = (
    injected?.mainnetAppUrl ??
    import.meta.env.VITE_MAINNET_APP_URL ??
    ""
  ).trim();

  const hoodiEnabled =
    typeof injected?.hoodiEnabled === "boolean"
      ? injected.hoodiEnabled
      : Boolean(import.meta.env.VITE_HOODI_API_URL || hoodiAppUrl);

  const mainnetEnabled =
    typeof injected?.mainnetEnabled === "boolean"
      ? injected.mainnetEnabled
      : Boolean(import.meta.env.VITE_MAINNET_API_URL || mainnetAppUrl);

  const hoodiRpcEnabled =
    typeof injected?.hoodiRpcEnabled === "boolean"
      ? injected.hoodiRpcEnabled
      : Boolean(import.meta.env.VITE_HOODI_RPC_URL);

  const mainnetRpcEnabled =
    typeof injected?.mainnetRpcEnabled === "boolean"
      ? injected.mainnetRpcEnabled
      : Boolean(import.meta.env.VITE_MAINNET_RPC_URL);

  return {
    hoodiEnabled,
    mainnetEnabled,
    hoodiRpcEnabled,
    mainnetRpcEnabled,
    hoodiAppUrl,
    mainnetAppUrl,
  };
};

export const runtimeConfig: RuntimeConfig = getRuntimeConfig();
