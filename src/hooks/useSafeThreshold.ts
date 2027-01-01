import { useQuery } from "@tanstack/react-query";
import { useChainId, useConnection, usePublicClient } from "wagmi";

import type { SubmittedTransaction } from "@/types";
import { getSafeThreshold } from "@/utils/safe";

export const useSafeThreshold = (
  submission?: SubmittedTransaction,
): number | undefined => {
  const connectedChainId = useChainId();
  const connection = useConnection();
  const chainId = submission?.chainId ?? connectedChainId;
  const address = submission?.address ?? connection.address;
  const offline = !submission && connection.connector?.id === "offline";
  const publicClient = usePublicClient({ chainId });

  const { data } = useQuery({
    queryKey: ["safe-threshold", chainId, address],
    queryFn: () =>
      publicClient && address ? getSafeThreshold(publicClient, address) : null,
    enabled: !!publicClient && !!address && !offline,
    staleTime: 60_000,
  });

  return offline ? undefined : (data ?? undefined);
};
