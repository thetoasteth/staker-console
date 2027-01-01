import { useQuery } from "@tanstack/react-query";
import { getPublicClient } from "@wagmi/core";
import type { Address, Hash } from "viem";
import { useChainId } from "wagmi";

import { config } from "@/config/wagmi";
import { EXECUTION_FAILURE_TOPIC } from "@/utils/safe";

export async function checkReceipt(
  chainId: number,
  hash: Hash,
  signal?: AbortSignal,
  safeAddress?: Address,
) {
  const client = getPublicClient(config, { chainId });
  if (!client) throw new Error("Execution RPC unavailable");
  let expectedHash = hash;
  const receipt = await client.waitForTransactionReceipt({
    hash,
    signal,
    timeout: safeAddress ? 0 : undefined,
    onReplaced({ reason, transaction }) {
      if (reason === "repriced") expectedHash = transaction.hash;
    },
  });
  if (receipt.transactionHash.toLowerCase() !== expectedHash.toLowerCase()) {
    throw new Error(
      "Transaction cancelled or replaced. Check the wallet before starting another request.",
    );
  }
  if (receipt.status !== "success")
    throw new Error("Transaction reverted on-chain.");
  // Some Safes return the outer transaction hash directly. Its receipt can
  // succeed even when the Safe reports that the inner request failed.
  if (
    safeAddress &&
    receipt.logs.some(
      (log) =>
        log.address.toLowerCase() === safeAddress.toLowerCase() &&
        log.topics[0] === EXECUTION_FAILURE_TOPIC,
    )
  ) {
    throw new Error(
      "Your Safe executed this transaction, but the request inside it failed",
    );
  }
  return receipt.transactionHash;
}

export function useReceipt(hash?: Hash, safeAddress?: Address) {
  const chainId = useChainId();
  const result = useQuery({
    queryKey: ["confirmedTransaction", chainId, hash, safeAddress],
    enabled: !!hash,
    queryFn: ({ signal }) => checkReceipt(chainId, hash!, signal, safeAddress),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return {
    isConfirmed: !!hash && result.isSuccess,
    isPendingConfirmation: result.isFetching,
    confirmError: result.isFetching ? null : result.error,
    checkStatus: () => {
      if (hash) void result.refetch({ cancelRefetch: false });
    },
    receiptHash: result.data ?? hash,
  };
}
