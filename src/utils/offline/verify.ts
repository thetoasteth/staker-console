import {
  type Address,
  type Hex,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  serializeTransaction,
  type TransactionSerializable,
  type TransactionSerialized,
} from "viem";

import type { OfflineTransactionDetails } from "@/types";

export function formatTransaction(transaction: TransactionSerializable) {
  return JSON.stringify(
    transaction,
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2,
  );
}

export async function verifySignedTransaction(
  signed: Hex,
  expected: OfflineTransactionDetails,
  address: Address,
) {
  const serializedTransaction = signed as TransactionSerialized;
  const signer = await recoverTransactionAddress({ serializedTransaction });
  if (signer.toLowerCase() !== address.toLowerCase()) {
    throw new Error("The signer does not match the offline wallet.");
  }
  const parsed = parseTransaction(serializedTransaction);
  // Compare the entire signing payload, including access lists and legacy fees.
  const unsigned = serializeTransaction({
    ...parsed,
    r: undefined,
    s: undefined,
    v: undefined,
    yParity: undefined,
    sidecars: undefined,
  });
  if (
    expected.transaction.value === undefined ||
    parsed.chainId !== expected.transaction.chainId ||
    unsigned !== expected.unsignedSerialized ||
    unsigned !== serializeTransaction(expected.transaction) ||
    keccak256(unsigned) !== expected.signingHash
  ) {
    throw new Error(
      "The signed transaction differs from the reviewed request.",
    );
  }
}
