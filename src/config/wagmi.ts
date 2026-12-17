import {
  custom,
  http,
  type Chain,
  type EIP1193Provider,
  type Transport,
} from "viem";
import { hoodi as viemHoodi, mainnet as viemMainnet } from "viem/chains";
import { createConfig, type Config } from "wagmi";
import { injected } from "wagmi/connectors";

import { runtimeConfig } from "./runtimeConfig";

const getLocalRpcUrl = (
  networkPath: "/rpc/mainnet" | "/rpc/hoodi",
): string => {
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}${networkPath}`;
  }
  return networkPath;
};

// Override default viem chain RPC URLs so nothing can ever fall back to
// third-party public RPC endpoints.
export const localMainnet: Chain = {
  ...viemMainnet,
  rpcUrls: {
    default: { http: [getLocalRpcUrl("/rpc/mainnet")] },
  },
};

export const localHoodi: Chain = {
  ...viemHoodi,
  rpcUrls: {
    default: { http: [getLocalRpcUrl("/rpc/hoodi")] },
  },
};

const definedNetworks: Chain[] = [];

if (runtimeConfig.mainnetEnabled) {
  definedNetworks.push(localMainnet);
}

if (runtimeConfig.hoodiEnabled) {
  definedNetworks.push(localHoodi);
}

export const isAppConfigured = definedNetworks.length > 0;

export const networks: [Chain, ...Chain[]] =
  definedNetworks.length > 0
    ? (definedNetworks as [Chain, ...Chain[]])
    : [localHoodi];

const getWindowEthereum = (): EIP1193Provider | undefined => {
  if (typeof window === "undefined") {
    return undefined;
  }
  return (window as Window & { ethereum?: EIP1193Provider }).ethereum;
};

const createBrowserWalletTransport = (
  networkLabel: string,
  envVarName: string,
  getConfig: () => Config,
): Transport =>
  custom({
    async request({
      method,
      params,
    }: {
      method: string;
      params?: unknown;
    }) {
      const currentConfig = getConfig();
      const activeUid = currentConfig.state.current;
      const activeConnection = activeUid
        ? currentConfig.state.connections.get(activeUid)
        : undefined;

      if (activeConnection && activeConnection.connector.id !== "offline") {
        const provider = (await activeConnection.connector.getProvider()) as
          | EIP1193Provider
          | undefined;
        if (provider?.request) {
          return provider.request({ method, params } as never);
        }
      }

      const injectedProvider = getWindowEthereum();
      if (injectedProvider?.request) {
        return injectedProvider.request({ method, params } as never);
      }

      throw new Error(
        `No local ${networkLabel} RPC configured. Set ${envVarName} or connect a browser wallet.`,
      );
    },
  });

const buildTransport = (
  chain: Chain,
  rpcEnabled: boolean,
  networkPath: "/rpc/mainnet" | "/rpc/hoodi",
  envVarName: string,
): Transport => {
  if (rpcEnabled) {
    return http(getLocalRpcUrl(networkPath));
  }
  return createBrowserWalletTransport(chain.name, envVarName, () => config);
};

export const config: Config = createConfig({
  chains: networks,
  connectors: [injected()],
  multiInjectedProviderDiscovery: true,
  transports: {
    [localMainnet.id]: buildTransport(
      localMainnet,
      runtimeConfig.mainnetRpcEnabled,
      "/rpc/mainnet",
      "MAINNET_RPC_URL",
    ),
    [localHoodi.id]: buildTransport(
      localHoodi,
      runtimeConfig.hoodiRpcEnabled,
      "/rpc/hoodi",
      "HOODI_RPC_URL",
    ),
  },
});
