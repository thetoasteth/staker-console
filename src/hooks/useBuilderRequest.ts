import BigNumber from "bignumber.js";
import { useRef, useState } from "react";
import { useChainId, useSendTransaction } from "wagmi";

import {
  getBuilderDepositContractAddress,
  getBuilderExitContractAddress,
} from "@/config/networks";
import {
  Builder,
  DepositData,
  OfflineTransactionDetails,
  SubmittedTransaction,
} from "@/types";
import {
  generateBuilderDepositCalldata,
  generateBuilderExitCalldata,
  getBuilderDepositFee,
  getBuilderDepositValue,
  getBuilderExitFee,
  getBuilderWithdrawalCredentials,
} from "@/utils/builder";
import {
  beginUnsignedTxRequest,
  rejectUnsignedTx,
  resetUnsignedTx,
  UnsignedTxRequest,
} from "@/utils/offline";

import { fetchBuilder } from "./useBuilderLookup";
import { useSigningContext } from "./useSigningContext";
import { useTransactionConfirmation } from "./useTransactionConfirmation";

interface BuilderRequest {
  to: `0x${string}`;
  getFee: () => Promise<bigint | undefined>;
  newPubkey?: string;
  getData: () => `0x${string}`;
  getValue: (fee: bigint) => bigint;
}

export const useBuilderRequest = () => {
  const chainId = useChainId();
  const [offlineData, setOfflineData] = useState<
    OfflineTransactionDetails | undefined
  >();
  const [offlineError, setOfflineError] = useState<Error | undefined>();
  const [submission, setSubmission] = useState<SubmittedTransaction>();
  const [prepareError, setPrepareError] = useState<Error | undefined>();
  const [hasStarted, setHasStarted] = useState(false);
  const [feeReview, setFeeReview] = useState<{
    fee: bigint;
    request: BuilderRequest;
  } | null>(null);
  const approvedFeeRef = useRef<bigint | undefined>(undefined);

  const {
    mutate: sendTransaction,
    isPending: isPendingSignature,
    error: sendError,
    reset: resetSendTransaction,
  } = useSendTransaction();

  const signingContext = useSigningContext();
  const { confirmError, checkStatus, receiptHash, safeThreshold, isConfirmed } =
    useTransactionConfirmation(submission);

  const sendRequest = async (request: BuilderRequest) => {
    setOfflineData(undefined);
    setOfflineError(undefined);
    setSubmission(undefined);
    setPrepareError(undefined);
    setFeeReview(null);
    setHasStarted(true);

    const fee = await request.getFee();

    if (fee === undefined) {
      setPrepareError(
        new Error(
          "Unable to retrieve the builder request fee. Please try again.",
        ),
      );
      return;
    }

    if (approvedFeeRef.current === undefined || fee > approvedFeeRef.current) {
      setFeeReview({ fee, request });
      return;
    }

    await dispatchRequest(request, fee);
  };

  const dispatchRequest = async (
    { to, getData, getValue, newPubkey }: BuilderRequest,
    fee: bigint,
  ) => {
    let data: `0x${string}`;
    const verifyBeforeBroadcast = async () => {
      if (newPubkey && (await fetchBuilder(newPubkey, chainId))) {
        throw new Error("Builder already exists. Use Top-Up to add funds.");
      }
    };
    try {
      await verifyBeforeBroadcast();
      data = getData();
    } catch (e) {
      setPrepareError(e as Error);
      return;
    }

    let wallet;
    try {
      wallet = await signingContext();
    } catch (error) {
      setPrepareError(error as Error);
      return;
    }
    const isOffline = wallet.connector.id === "offline";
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
        to,
        value: getValue(fee),
        data,
      },
      {
        onSuccess: (hash) => {
          if (!isOffline) {
            setSubmission({
              hash,
              address: wallet.account,
              chainId: wallet.chainId,
            });
          }
        },
        onError: (e) => {
          console.error(e);
          if (unsignedTxRequest) {
            rejectUnsignedTx(unsignedTxRequest.token, e);
          }
        },
      },
    );

    if (unsignedTxRequest) {
      try {
        const offline = await unsignedTxRequest.promise;
        if (offline) {
          setOfflineData({ ...offline, verifyBeforeBroadcast });
        }
      } catch (e) {
        console.error(e);
        setOfflineError(e as Error);
      }
    }
  };

  const sendBuilderTopUp = (builder: Builder, amountInEther: BigNumber.Value) =>
    sendRequest({
      to: getBuilderDepositContractAddress(chainId),
      getFee: () => getBuilderDepositFee(chainId),
      getData: () =>
        generateBuilderDepositCalldata(
          builder.pubkey,
          amountInEther,
          getBuilderWithdrawalCredentials(builder.executionAddress),
        ),
      getValue: (fee) => getBuilderDepositValue(amountInEther, fee),
    });

  const sendBuilderDeposit = (deposit: DepositData) => {
    const amountInEther = new BigNumber(deposit.amount).shiftedBy(-9);

    return sendRequest({
      newPubkey: `0x${deposit.pubkey.toLowerCase()}`,
      to: getBuilderDepositContractAddress(chainId),
      getFee: () => getBuilderDepositFee(chainId),
      getData: () =>
        generateBuilderDepositCalldata(
          `0x${deposit.pubkey}`,
          amountInEther,
          `0x${deposit.withdrawal_credentials}`,
          `0x${deposit.signature}`,
        ),
      getValue: (fee) => getBuilderDepositValue(amountInEther, fee),
    });
  };

  const sendBuilderExit = (builder: Builder) =>
    sendRequest({
      to: getBuilderExitContractAddress(chainId),
      getFee: () => getBuilderExitFee(chainId),
      getData: () => generateBuilderExitCalldata(builder.pubkey),
      getValue: (fee) => fee,
    });

  const approveFee = (fee: bigint | undefined) => {
    approvedFeeRef.current = fee;
  };

  const signAnyway = () => {
    if (!feeReview) {
      return;
    }
    approveFee(feeReview.fee);
    setFeeReview(null);
    dispatchRequest(feeReview.request, feeReview.fee);
  };

  const reset = () => {
    setFeeReview(null);
    setOfflineData(undefined);
    setOfflineError(undefined);
    setSubmission(undefined);
    setPrepareError(undefined);
    setHasStarted(false);
    resetSendTransaction();
    resetUnsignedTx();
  };

  return {
    approveFee,
    confirmError,
    feeReview: feeReview?.fee,
    isConfirmed,
    isPendingSignature:
      hasStarted &&
      (isPendingSignature || !submission) &&
      !prepareError &&
      !feeReview,
    offlineData,
    offlineError: offlineError ?? prepareError ?? sendError ?? undefined,
    reset,
    sendBuilderDeposit,
    sendBuilderExit,
    sendBuilderTopUp,
    sendError: sendError ?? (prepareError as unknown as typeof sendError),
    signAnyway,
    safeThreshold,
    txHash: receiptHash,
    checkStatus,
  };
};
