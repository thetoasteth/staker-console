import { useQuery } from "@tanstack/react-query";
import { useConnection, useChainId } from "wagmi";

import { getGloasForkEpoch } from "@/config/networks";

import { fetchBuilders } from "./useBuilders";
import { useCurrentEpoch } from "./useCurrentEpoch";

export const useBuilderSupport = () => {
  const chainId = useChainId();
  const currentEpoch = useCurrentEpoch();
  const forkEpoch = getGloasForkEpoch(chainId);

  const { address } = useConnection();
  const ready =
    forkEpoch !== undefined &&
    currentEpoch !== undefined &&
    currentEpoch >= forkEpoch;
  const capability = useQuery({
    queryKey: ["builders", address, chainId],
    queryFn: () => fetchBuilders(address, chainId),
    enabled: ready && !!address,
    retry: false,
  });

  if (forkEpoch === undefined) {
    return { forkEpoch, isLoading: false, isSupported: false };
  }

  if (currentEpoch === undefined) {
    return { forkEpoch, isLoading: true, isSupported: false };
  }

  return {
    forkEpoch,
    isLoading: capability.isLoading,
    backendUnavailable: ready && capability.isError,
    isSupported: ready && !!address && capability.isSuccess,
  };
};
