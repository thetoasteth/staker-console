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

  return {
    hoodiEnabled: injected?.hoodiEnabled ?? false,
    mainnetEnabled: injected?.mainnetEnabled ?? false,
    hoodiRpcEnabled: injected?.hoodiRpcEnabled ?? false,
    mainnetRpcEnabled: injected?.mainnetRpcEnabled ?? false,
    hoodiAppUrl: injected?.hoodiAppUrl ?? "",
    mainnetAppUrl: injected?.mainnetAppUrl ?? "",
  };
};

export const runtimeConfig: RuntimeConfig = getRuntimeConfig();
