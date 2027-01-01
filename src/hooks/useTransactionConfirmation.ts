import { useEffect, useState } from "react";
import { Hash } from "viem";
import { useChainId, useConnection, usePublicClient } from "wagmi";

import { SafeExecution, waitForSafeExecution } from "@/utils/safe";

import { useReceipt } from "./useReceipt";
import { useSafeThreshold } from "./useSafeThreshold";

const SAFE_EXECUTION_ERROR = new Error(
  "Your Safe executed this transaction, but the request inside it failed",
);

export const useTransactionConfirmation = (hash: Hash | undefined) => {
  const chainId = useChainId();
  const { address } = useConnection();
  const publicClient = usePublicClient({ chainId });
  const threshold = useSafeThreshold();
  const [found, setFound] = useState<
    { execution: SafeExecution; hash: Hash } | undefined
  >();

  const isSafe = threshold !== undefined;
  const execution = found && found.hash === hash ? found.execution : undefined;
  // A Safe can return either a proposal hash or an on-chain hash. Keep
  // checking the latter without timing out while collecting signatures.
  const receipt = useReceipt(
    execution ? undefined : hash,
    isSafe ? address : undefined,
  );
  const isSettled =
    !!execution || receipt.isConfirmed || !!receipt.confirmError;

  useEffect(() => {
    if (!hash || !address || !publicClient || !isSafe || isSettled) {
      return;
    }

    const controller = new AbortController();

    void waitForSafeExecution(publicClient, {
      safeAddress: address,
      safeTxHash: hash,
      signal: controller.signal,
    }).then((execution) => {
      if (execution && !controller.signal.aborted) {
        setFound({ execution, hash });
      }
    });

    return () => controller.abort();
  }, [address, hash, isSafe, isSettled, publicClient]);

  if (execution) {
    return {
      confirmError: execution.isSuccess ? null : SAFE_EXECUTION_ERROR,
      isPendingConfirmation: false,
      isConfirmed: execution.isSuccess,
      checkStatus: () => setFound(undefined),
      safeThreshold: undefined,
      receiptHash: execution.receipt.transactionHash,
    };
  }

  return {
    ...receipt,
    safeThreshold: hash && !isSettled ? threshold : undefined,
  };
};
