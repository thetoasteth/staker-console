import { useState } from "react";
import { keccak256 } from "viem";
import { useConnection } from "wagmi";
import { getPublicClient } from "wagmi/actions";

import { config, hasLocalRpc } from "@/config/wagmi";
import { OfflineTransactionDetails } from "@/types";
import { verifySignedTransaction } from "@/utils/offline/verify";

import { useReceipt } from "./useReceipt";
import { useSigningContext } from "./useSigningContext";

export const useOfflineTransaction = () => {
  const { address } = useConnection();
  const [txHash, setTxHash] = useState<`0x${string}` | undefined>();

  const signingContext = useSigningContext();
  const {
    confirmError,
    checkStatus,
    receiptHash,
    isConfirmed,
    isPendingConfirmation,
  } = useReceipt(txHash);

  const submitTransaction = async (
    hash: `0x${string}`,
    offlineData: OfflineTransactionDetails,
  ): Promise<`0x${string}`> => {
    if (!address) throw new Error("Wallet disconnected.");
    await verifySignedTransaction(hash, offlineData, address);
    await offlineData.verifyBeforeBroadcast?.();
    const wallet = await signingContext();
    if (
      wallet.connector.id !== "offline" ||
      !hasLocalRpc(wallet.chainId) ||
      wallet.chainId !== offlineData.transaction.chainId
    ) {
      throw new Error("Reconnect the original offline account and network.");
    }
    const client = getPublicClient(config, { chainId: wallet.chainId });
    if (!client) throw new Error("Local execution RPC unavailable.");

    // A broadcast timeout can still mean the node received the transaction.
    const transactionHash = keccak256(hash);
    setTxHash(transactionHash);
    await client.sendRawTransaction({ serializedTransaction: hash });
    return transactionHash;
  };

  const reset = () => {
    setTxHash(undefined);
  };

  return {
    confirmError,
    isConfirmed,
    isPendingConfirmation,
    reset,
    submitTransaction,
    txHash: receiptHash,
    checkStatus,
  };
};
