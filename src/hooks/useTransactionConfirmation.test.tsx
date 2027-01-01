// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot, Root } from "react-dom/client";
import { Hash } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SafeExecution } from "@/utils/safe";

import { useTransactionConfirmation } from "./useTransactionConfirmation";

const mocks = vi.hoisted(() => ({
  client: {},
  checkStatus: vi.fn(),
  receipt: {
    data: undefined as { status: string; transactionHash: Hash } | undefined,
    error: null as Error | null,
    isPending: true,
    isSuccess: false,
  },
  threshold: undefined as number | undefined,
  waitForSafeExecution: vi.fn(),
}));

vi.mock("wagmi", () => ({
  useChainId: () => 1,
  usePublicClient: () => mocks.client,
}));

vi.mock("./useReceipt", () => ({
  useReceipt: (hash?: Hash) => ({
    checkStatus: mocks.checkStatus,
    receiptHash: mocks.receipt.data?.transactionHash ?? hash,
    confirmError: mocks.receipt.error,
    isConfirmed: mocks.receipt.isSuccess,
    isPendingConfirmation: mocks.receipt.isPending,
  }),
}));

vi.mock("./useSafeThreshold", () => ({
  useSafeThreshold: () => mocks.threshold,
}));

vi.mock("@/utils/safe", () => ({
  waitForSafeExecution: mocks.waitForSafeExecution,
}));

const hash: Hash = `0x${"ab".repeat(32)}`;
const transactionHash: Hash = `0x${"ef".repeat(32)}`;

let confirmation: ReturnType<typeof useTransactionConfirmation>;
let finish: (execution: SafeExecution) => void;
let root: Root;

const Harness = ({ hash: current }: { hash?: Hash }) => {
  const result = useTransactionConfirmation(
    current ? { hash: current, address: "0x5afe", chainId: 1 } : undefined,
  );
  useEffect(() => {
    confirmation = result;
  });
  return null;
};

const render = (current?: Hash) =>
  act(async () => root.render(<Harness hash={current} />));

const execute = (isSuccess: boolean) =>
  act(async () =>
    finish({
      isSuccess,
      receipt: { status: "success", transactionHash },
    } as SafeExecution),
  );

describe("useTransactionConfirmation", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.threshold = undefined;
    mocks.receipt = {
      data: undefined,
      error: null,
      isPending: true,
      isSuccess: false,
    };
    mocks.waitForSafeExecution.mockReset().mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    root = createRoot(document.createElement("div"));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it("leaves a regular wallet to the normal receipt check", async () => {
    await render(hash);
    expect(mocks.waitForSafeExecution).not.toHaveBeenCalled();
    expect(confirmation.safeThreshold).toBeUndefined();

    const receipt = { status: "success", transactionHash: hash };
    mocks.receipt = {
      data: receipt,
      error: null,
      isPending: false,
      isSuccess: true,
    };
    await render(hash);
    expect(confirmation).toMatchObject({
      isConfirmed: true,
      receiptHash: hash,
    });
  });

  it("preserves status checks and the repriced hash for a regular transaction", async () => {
    const error = new Error("RPC offline");
    mocks.receipt = {
      data: undefined,
      error,
      isPending: false,
      isSuccess: false,
    };
    await render(hash);
    expect(confirmation.confirmError).toBe(error);
    confirmation.checkStatus();
    expect(mocks.checkStatus).toHaveBeenCalledOnce();
    mocks.receipt = {
      data: { status: "success", transactionHash },
      error: null,
      isPending: false,
      isSuccess: true,
    };
    await render(hash);
    expect(confirmation.receiptHash).toBe(transactionHash);
  });

  it("waits for a Safe to execute, then reports the real transaction", async () => {
    mocks.threshold = 2;
    await render(hash);
    expect(confirmation).toMatchObject({
      isConfirmed: false,
      safeThreshold: 2,
    });

    await execute(true);
    expect(confirmation).toMatchObject({
      confirmError: null,
      isConfirmed: true,
      safeThreshold: undefined,
      receiptHash: transactionHash,
    });
  });

  it("reports an error when the request inside the Safe transaction fails", async () => {
    mocks.threshold = 2;
    await render(hash);
    await execute(false);

    expect(confirmation.isConfirmed).toBe(false);
    expect(confirmation.confirmError?.message).toContain("failed");
  });

  it("stops watching once the normal check finds the transaction", async () => {
    mocks.threshold = 1;
    await render(hash);
    const { signal } = mocks.waitForSafeExecution.mock.calls[0][1];
    mocks.receipt = {
      data: { status: "success", transactionHash: hash },
      error: null,
      isPending: false,
      isSuccess: true,
    };
    await render(hash);

    expect(signal.aborted).toBe(true);
    expect(confirmation).toMatchObject({
      isConfirmed: true,
      receiptHash: hash,
    });
  });

  it("does not carry a result over to the next transaction", async () => {
    mocks.threshold = 2;
    await render(hash);
    await execute(true);
    await render(undefined);
    expect(confirmation.isConfirmed).toBe(false);

    await render(`0x${"12".repeat(32)}`);
    expect(confirmation).toMatchObject({
      isConfirmed: false,
      safeThreshold: 2,
    });
  });
});
