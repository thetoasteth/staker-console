import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useChainId } from "wagmi";

import { getBuilderDepositFee, getBuilderExitFee } from "@/utils/builder";
import { getFeeLevel } from "@/utils/queue";

export type BuilderRequestType = "deposit" | "exit";

export const useBuilderFee = (type: BuilderRequestType, enabled: boolean) => {
  const chainId = useChainId();
  const [acceptedFee, setAcceptedFee] = useState<bigint>();

  const { data, isError } = useQuery({
    queryKey: ["builderFee", type, chainId],
    queryFn: () =>
      type === "deposit"
        ? getBuilderDepositFee(chainId)
        : getBuilderExitFee(chainId),
    enabled,
    refetchInterval: 12 * 1000,
    gcTime: 0,
  });

  const fee = isError ? undefined : data;
  const feeLevel = fee === undefined ? undefined : getFeeLevel(fee);

  const feeAcknowledged = fee !== undefined && acceptedFee === fee;

  const requiresFeeConfirmation = feeLevel === "excessive";

  return {
    fee,
    feeAcknowledged,
    isFeeAccepted:
      fee !== undefined && (!requiresFeeConfirmation || feeAcknowledged),
    requiresFeeConfirmation,
    setFeeAcknowledged: (accepted: boolean) =>
      setAcceptedFee(accepted ? fee : undefined),
  };
};
