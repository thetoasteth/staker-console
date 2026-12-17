import { keccak256, serializeTransaction } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";

import { formatTransaction, verifySignedTransaction } from "./verify";

const signer = privateKeyToAccount(generatePrivateKey());
const tx = {
  type: "eip1559",
  chainId: 560048,
  nonce: 0,
  to: signer.address,
  value: 32000000000000000001n,
  gas: 21000n,
  maxPriorityFeePerGas: 1n,
  maxFeePerGas: 2n,
} as const;
const unsignedSerialized = serializeTransaction(tx);
const expected = {
  transaction: tx,
  unsignedSerialized,
  signingHash: keccak256(unsignedSerialized),
};

describe("offline signing", () => {
  it("displays exact wei values without modifying BigInt globally", () => {
    expect(JSON.parse(formatTransaction(tx)).value).toBe(
      "32000000000000000001",
    );
    expect(() => JSON.stringify(1n)).toThrow();
  });

  it("accepts an identical signed transaction", async () => {
    await expect(
      verifySignedTransaction(
        await signer.signTransaction(tx),
        expected,
        signer.address,
      ),
    ).resolves.toBeUndefined();
  });

  it("rejects a different signer", async () => {
    const other = privateKeyToAccount(generatePrivateKey());
    await expect(
      verifySignedTransaction(
        await other.signTransaction(tx),
        expected,
        signer.address,
      ),
    ).rejects.toThrow(/signer/);
  });

  it("rejects changed access lists, network, value, nonce and fee", async () => {
    for (const change of [
      { accessList: [{ address: signer.address, storageKeys: [] }] },
      { chainId: 1 },
      { value: tx.value - 1n },
      { nonce: 1 },
      { maxFeePerGas: 3n },
    ]) {
      const signed = await signer.signTransaction({ ...tx, ...change });
      await expect(
        verifySignedTransaction(signed, expected, signer.address),
      ).rejects.toThrow(/differs/);
    }
  });
});
