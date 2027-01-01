import { SendTransactionErrorType } from "@wagmi/core";
import type { Address, Hash, TransactionSerializable } from "viem";

import { Validator } from "./validator";

export enum TransactionState {
  pending = "pending",
  verifying = "verifying",
  review = "review",
  signing = "signing",
  confirming = "confirming",
  success = "success",
  error = "error",
  skip = "skip",
}

export interface SubmittedTransaction {
  address: Address;
  chainId: number;
  hash: Hash;
}

export interface Transaction {
  validator: Validator;
  state: TransactionState;
  txHash?: `0x${string}`;
  isSubmitted?: boolean;
  safeThreshold?: number;
  signingError?: SendTransactionErrorType | null;
  confirmationError?: Error | null;
}

export interface OfflineTransactionDetails {
  verifyBeforeBroadcast?: () => Promise<void>;
  signingHash: `0x${string}`;
  transaction: TransactionSerializable;
  unsignedSerialized: `0x${string}`;
}
