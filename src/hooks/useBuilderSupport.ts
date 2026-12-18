import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useChainId, useConnection } from "wagmi";

import { getGloasForkVersion, getSlotsPerEpoch } from "@/config/networks";
import { getActiveForkVersion, isForkVersionActive } from "@/utils/fork";

import { fetchBuilders } from "./useBuilders";
import { toEpoch, useHead } from "./useCurrentEpoch";
import { useForkInfo } from "./useForkInfo";

export const useBuilderSupport = () => {
  const chainId = useChainId();
  const { address } = useConnection();
  const forkVersion = getGloasForkVersion(chainId);
  const fork = useForkInfo();
  const head = useHead();
  const currentEpoch = toEpoch(head.data, getSlotsPerEpoch(chainId));

  const { refetch: refetchFork } = fork;
  const { refetch: refetchHead } = head;
  const refetch = useCallback(() => {
    refetchFork();
    refetchHead();
  }, [refetchFork, refetchHead]);

  const forkActive =
    !fork.isPending &&
    !head.isPending &&
    !fork.isLoadingError &&
    !head.isLoadingError &&
    currentEpoch !== undefined &&
    !!fork.data?.data &&
    isForkVersionActive(
      getActiveForkVersion(fork.data.data, currentEpoch),
      forkVersion,
    );

  const capability = useQuery({
    queryKey: ["builders", address, chainId],
    queryFn: () => fetchBuilders(address, chainId),
    enabled: forkActive && !!address,
    retry: false,
  });

  if (fork.isPending || head.isPending) {
    return {
      error: null,
      isLoading: true,
      isError: false,
      backendUnavailable: false,
      isSupported: false,
      refetch,
    };
  }

  if (
    fork.isLoadingError ||
    head.isLoadingError ||
    currentEpoch === undefined
  ) {
    return {
      error: fork.error ?? head.error,
      isLoading: false,
      isError: true,
      backendUnavailable: false,
      isSupported: false,
      refetch,
    };
  }

  return {
    error: capability.error,
    isLoading: forkActive && !!address && capability.isLoading,
    isError: false,
    backendUnavailable: forkActive && capability.isError,
    refetch,
    isSupported: forkActive && !!address && capability.isSuccess,
  };
};
