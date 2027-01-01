import { useMemo, useState } from "react";
import { useChainId, useConnection, useSendTransaction } from "wagmi";

import { OfflineTransactionDetails } from "@/types";
import {
  beginUnsignedTxRequest,
  rejectUnsignedTx,
  resetUnsignedTx,
  UnsignedTxRequest,
} from "@/utils/offline";
import { QueueFeeError } from "@/utils/queue";
import {
  generateWithdrawalCalldata,
  getContractAddress,
  getWithdrawalQueue,
} from "@/utils/withdraw";

import { useSigningContext } from "./useSigningContext";
import { useTransactionConfirmation } from "./useTransactionConfirmation";

export const useWithdraw = (maxFee: bigint) => {
  const chainId = useChainId();
  const currentConnection = useConnection();
  const [offlineData, setOfflineData] = useState<
    OfflineTransactionDetails | undefined
  >();
  const [offlineError, setOfflineError] = useState<Error | undefined>();
  const [txHash, setTxHash] = useState<`0x${string}` | undefined>();
  const [queueError, setQueueError] = useState<Error | undefined>();
  const [hasStarted, setHasStarted] = useState(false);

  const contractAddress = useMemo(() => getContractAddress(chainId), [chainId]);

  const {
    mutate: sendTransaction,
    isPending: isPendingSignature,
    error: sendError,
    isSuccess: isSendSuccess,
    reset: resetSendTransaction,
  } = useSendTransaction();

  const signingContext = useSigningContext();
  const {
    confirmError,
    checkStatus,
    receiptHash,
    safeThreshold,
    isConfirmed,
    isPendingConfirmation,
  } = useTransactionConfirmation(txHash);

  const sendWithdraw = async (
    pubkey: `0x${string}`,
    amount: string,
    approvedFee?: bigint,
  ) => {
    setOfflineData(undefined);
    setOfflineError(undefined);
    setTxHash(undefined);
    setQueueError(undefined);
    setHasStarted(true);
    const queue = await getWithdrawalQueue(chainId);

    if (!queue) {
      const error = new Error(
        "Unable to retrieve the withdrawal queue fee. Please try again.",
      );
      console.error(error);
      setQueueError(error);
      return;
    }

    const feeLimit = approvedFee ?? maxFee;

    if (queue.fee > feeLimit) {
      setQueueError(new QueueFeeError("withdrawal", queue.fee, feeLimit));
      return;
    }

    let wallet;
    try {
      wallet = await signingContext();
    } catch (error) {
      setQueueError(error as Error);
      return;
    }
    const isOffline = currentConnection?.connector?.id === "offline";
    let unsignedTxRequest: UnsignedTxRequest | undefined;
    if (isOffline) {
      try {
        unsignedTxRequest = beginUnsignedTxRequest();
      } catch (e) {
        console.error(e);
        setOfflineError(e as Error);
        return;
      }
    }

    sendTransaction(
      {
        ...wallet,
        to: contractAddress,
        value: queue.fee,
        data: generateWithdrawalCalldata(pubkey, amount),
      },
      {
        onSuccess: (hash) => {
          // Avoid setting the hash when using the offline connect to prevent polling for transaction confirmation
          if (!isOffline) {
            setTxHash(hash);
          }
        },
        onError: (e) => {
          if (unsignedTxRequest) {
            rejectUnsignedTx(unsignedTxRequest.token, e);
          }
        },
      },
    );

    if (unsignedTxRequest) {
      try {
        const data = await unsignedTxRequest.promise;
        if (data) {
          setOfflineData(data);
        }
      } catch (e) {
        console.error(e);
        setOfflineError(e as Error);
      }
    }
  };

  const reset = () => {
    setOfflineData(undefined);
    setOfflineError(undefined);
    setTxHash(undefined);
    setQueueError(undefined);
    setHasStarted(false);
    resetSendTransaction();
    resetUnsignedTx();
  };

  return {
    confirmError,
    contractAddress,
    sendError,
    isConfirmed,
    isPendingConfirmation: isPendingConfirmation && !!txHash,
    isPendingSignature:
      hasStarted && (isPendingSignature || !txHash) && !queueError,
    isSendSuccess,
    offlineData,
    offlineError: offlineError ?? sendError ?? undefined,
    queueError,
    reset,
    sendWithdraw,
    safeThreshold,
    txHash: receiptHash,
    checkStatus,
  };
};
