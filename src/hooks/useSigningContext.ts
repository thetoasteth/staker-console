import { getConnection, getPublicClient } from "@wagmi/core";
import { useLayoutEffect, useRef } from "react";
import { useChainId, useConnection } from "wagmi";

import { config, hasLocalRpc } from "@/config/wagmi";
import { sessionActive, verifySession } from "@/session";

export const useSigningContext = (enabled = true) => {
  const { address, connector } = useConnection();
  const chainId = useChainId();
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = enabled;
    return () => {
      mountedRef.current = false;
    };
  }, [enabled]);

  // Recheck the live connection after any simulations, lookups or fee requests.
  return async () => {
    if (
      !address ||
      !connector ||
      (connector.id === "offline" && !hasLocalRpc(chainId))
    ) {
      throw new Error(
        "Connect a wallet and configure a local RPC for offline signing.",
      );
    }
    const client = getPublicClient(config, { chainId });
    const [rpcChain, walletChain, accounts] = await Promise.all([
      client?.getChainId(),
      connector.getChainId(),
      connector.getAccounts(),
      verifySession(),
    ]);
    const active = getConnection(config);
    if (
      !mountedRef.current ||
      !sessionActive() ||
      active.connector?.uid !== connector.uid ||
      active.chainId !== chainId ||
      walletChain !== chainId ||
      rpcChain !== chainId ||
      active.address?.toLowerCase() !== address.toLowerCase() ||
      accounts[0]?.toLowerCase() !== address.toLowerCase()
    ) {
      throw new Error(
        "Wallet, account or network changed. Review the request again.",
      );
    }
    return { account: address, chainId, connector };
  };
};
