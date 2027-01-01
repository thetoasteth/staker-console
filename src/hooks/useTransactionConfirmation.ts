import { useEffect, useState } from "react";
import { useChainId, usePublicClient } from "wagmi";

import type { SubmittedTransaction } from "@/types";
import { SafeExecution, waitForSafeExecution } from "@/utils/safe";

import { useReceipt } from "./useReceipt";
import { useSafeThreshold } from "./useSafeThreshold";

const SAFE_EXECUTION_ERROR = new Error(
  "Your Safe executed this transaction, but the request inside it failed",
);

export const useTransactionConfirmation = (
  submission?: SubmittedTransaction,
) => {
  const connectedChainId = useChainId();
  const chainId = submission?.chainId ?? connectedChainId;
  const { hash, address } = submission ?? {};
  const publicClient = usePublicClient({ chainId });
  const threshold = useSafeThreshold(submission);
  const [found, setFound] = useState<
    (SubmittedTransaction & { execution: SafeExecution }) | undefined
  >();

  const isSafe = threshold !== undefined;
  const execution =
    found &&
    found.hash === hash &&
    found.address === address &&
    found.chainId === chainId
      ? found.execution
      : undefined;
  // A Safe can return either a proposal hash or an on-chain hash. Keep
  // checking the latter without timing out while collecting signatures.
  const receipt = useReceipt(execution ? undefined : hash, {
    address,
    chainId,
    isSafe,
  });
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
        setFound({ execution, hash, address, chainId });
      }
    });

    return () => controller.abort();
  }, [address, chainId, hash, isSafe, isSettled, publicClient]);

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
