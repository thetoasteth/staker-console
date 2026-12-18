import { useQuery } from "@tanstack/react-query";
import { useChainId, useConnection } from "wagmi";

import { getGloasForkVersion } from "@/config/networks";
import { isForkVersionActive } from "@/utils/fork";

import { fetchBuilders } from "./useBuilders";
import { useForkInfo } from "./useForkInfo";

export const useBuilderSupport = () => {
  const chainId = useChainId();
  const { address } = useConnection();
  const forkVersion = getGloasForkVersion(chainId);
  const { data, isPending, isLoadingError, error, refetch } = useForkInfo();

  const forkActive =
    !isPending &&
    !isLoadingError &&
    !!data?.data &&
    isForkVersionActive(data.data.current_version, forkVersion);

  const capability = useQuery({
    queryKey: ["builders", address, chainId],
    queryFn: () => fetchBuilders(address, chainId),
    enabled: forkActive && !!address,
    retry: false,
  });

  if (isPending) {
    return {
      error: null,
      isLoading: true,
      isError: false,
      backendUnavailable: false,
      isSupported: false,
      refetch,
    };
  }

  if (isLoadingError) {
    return {
      error,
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
