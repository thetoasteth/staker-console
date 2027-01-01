import { useQuery } from "@tanstack/react-query";
import { getPublicClient } from "@wagmi/core";
import type { Address, Hash } from "viem";
import { useChainId } from "wagmi";

import { config } from "@/config/wagmi";
import { EXECUTION_FAILURE_TOPIC } from "@/utils/safe";

interface ReceiptOptions {
  address?: Address;
  isSafe?: boolean;
  signal?: AbortSignal;
}

export async function checkReceipt(
  chainId: number,
  hash: Hash,
  { signal, address, isSafe }: ReceiptOptions = {},
) {
  const client = getPublicClient(config, { chainId });
  if (!client) throw new Error("Execution RPC unavailable");
  let expectedHash = hash;
  const receipt = await client.waitForTransactionReceipt({
    hash,
    signal,
    timeout: isSafe ? 0 : undefined,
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
  // The outer receipt can arrive before Safe detection finishes. Always check
  // for an inner failure emitted by the submitting wallet.
  if (
    address &&
    receipt.logs.some(
      (log) =>
        log.address.toLowerCase() === address.toLowerCase() &&
        log.topics[0] === EXECUTION_FAILURE_TOPIC,
    )
  ) {
    throw new Error(
      "Your Safe executed this transaction, but the request inside it failed",
    );
  }
  return receipt.transactionHash;
}

export function useReceipt(
  hash?: Hash,
  {
    address,
    chainId: submittedChainId,
    isSafe,
  }: {
    address?: Address;
    chainId?: number;
    isSafe?: boolean;
  } = {},
) {
  const connectedChainId = useChainId();
  const chainId = submittedChainId ?? connectedChainId;
  const result = useQuery({
    queryKey: ["confirmedTransaction", chainId, hash, address, isSafe],
    enabled: !!hash,
    queryFn: ({ signal }) =>
      checkReceipt(chainId, hash!, { signal, address, isSafe }),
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
