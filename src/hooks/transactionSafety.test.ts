import { keccak256, serializeTransaction } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TransactionState } from "@/types";
import { EXECUTION_FAILURE_TOPIC } from "@/utils/safe";

import { useConsolidate } from "./useConsolidate";
import { useDeposit } from "./useDeposit";
import { useOfflineTransaction } from "./useOfflineTransaction";
import { checkReceipt, useReceipt } from "./useReceipt";
import { useSigningContext } from "./useSigningContext";
import { useTransactions } from "./useTransactions";
import { useWithdraw } from "./useWithdraw";

vi.mock("@/session", () => ({
  sessionFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
  sessionActive: () => mocks.sessionActive(),
  verifySession: async () => ({}),
}));

const mocks = vi.hoisted(() => {
  const account = "0x" + "11".repeat(20);
  const connector = {
    uid: "active",
    id: "injected",
    getChainId: vi.fn(),
    getAccounts: vi.fn(),
  };
  return {
    connection: { address: account, connector, chainId: 1 },
    active: vi.fn(),
    sessionActive: vi.fn(),
    rpcChain: vi.fn(),
    receipt: vi.fn(),
    localRpc: vi.fn(),
    send: vi.fn(),
    broadcast: vi.fn(),
    setState: vi.fn(),
    refetch: vi.fn(),
    queue: vi.fn(),
    unmount: () => {},
    transactions: [] as unknown[],
  };
});

vi.mock("react", () => ({
  useMemo: (fn: () => unknown) => fn(),
  useRef: (current: unknown) => ({ current }),
  useLayoutEffect: (mount: () => () => void) => {
    mocks.unmount = mount();
  },
  useEffect: vi.fn(),
  useState: (value: unknown) => [
    Array.isArray(value) ? mocks.transactions : value,
    mocks.setState,
  ],
}));
vi.mock("@/config/wagmi", () => ({ config: {}, hasLocalRpc: mocks.localRpc }));
vi.mock("wagmi", () => ({
  useConnection: () => mocks.connection,
  usePublicClient: () => ({}),
  useChainId: () => 1,
  useSendTransaction: () => ({ mutate: mocks.send }),
}));
vi.mock("wagmi/actions", () => ({
  getPublicClient: () => ({ sendRawTransaction: mocks.broadcast }),
}));
vi.mock("@wagmi/core", () => ({
  getConnection: mocks.active,
  getPublicClient: () => ({
    getChainId: mocks.rpcChain,
    waitForTransactionReceipt: mocks.receipt,
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ error: new Error("RPC offline"), refetch: mocks.refetch }),
}));
vi.mock("@/utils/queue", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/queue")>()),
  getQueue: mocks.queue,
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  mocks.transactions = [];
  mocks.connection.address = "0x" + "11".repeat(20);
  mocks.connection.connector.id = "injected";
  mocks.connection.connector.getChainId.mockResolvedValue(1);
  mocks.connection.connector.getAccounts.mockResolvedValue([
    mocks.connection.address,
  ]);
  mocks.rpcChain.mockResolvedValue(1);
  mocks.active.mockReturnValue(mocks.connection);
  mocks.sessionActive.mockReturnValue(true);
  mocks.localRpc.mockReturnValue(true);
});

describe("wallet identity at dispatch", () => {
  it("binds the exact reviewed sender, connector and chain", async () => {
    await expect(useSigningContext()()).resolves.toEqual({
      account: mocks.connection.address,
      chainId: 1,
      connector: mocks.connection.connector,
    });
  });
  it("blocks an unsupported wallet network, mismatched RPC, changed account or connector", async () => {
    const guard = useSigningContext();
    mocks.connection.connector.getChainId.mockResolvedValueOnce(560048);
    await expect(guard()).rejects.toThrow(/changed/);
    mocks.rpcChain.mockResolvedValueOnce(560048);
    await expect(guard()).rejects.toThrow(/changed/);
    mocks.connection.connector.getAccounts.mockResolvedValueOnce(["0xother"]);
    await expect(guard()).rejects.toThrow(/changed/);
    mocks.active.mockReturnValueOnce({
      ...mocks.connection,
      connector: { uid: "other" },
    });
    await expect(guard()).rejects.toThrow(/changed/);
    const pending = guard();
    mocks.unmount();
    await expect(pending).rejects.toThrow(/changed/);
  });
  it("blocks signing when another tab locks during preflight", async () => {
    const guard = useSigningContext();
    const pending = guard();
    mocks.sessionActive.mockReturnValue(false);
    await expect(pending).rejects.toThrow();
  });

  it("never tries the browser provider for offline signing without a local RPC", async () => {
    mocks.connection.connector.id = "offline";
    mocks.localRpc.mockReturnValue(false);
    await expect(useSigningContext()()).rejects.toThrow(/local RPC/);
    expect(mocks.rpcChain).not.toHaveBeenCalled();
  });
});

describe("receipt recovery", () => {
  it("rejects a failed inner Safe call even when the outer transaction succeeded", async () => {
    const safe = "0x5afe";
    mocks.receipt.mockResolvedValueOnce({
      transactionHash: "0x01",
      status: "success",
      logs: [{ address: safe, topics: [EXECUTION_FAILURE_TOPIC] }],
    });
    await expect(
      checkReceipt(1, "0x01", { address: safe, isSafe: true }),
    ).rejects.toThrow(/inside it failed/);
  });

  it("rechecks the original receipt without requesting another signature", () => {
    const status = useReceipt("0x01");
    expect(status.receiptHash).toBe("0x01");
    status.checkStatus();
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("never resets or resends a submitted multi-request item after a receipt failure", () => {
    const pubkey = "0x12";
    const processTransaction = vi.fn();
    const reset = vi.fn();
    mocks.transactions = [
      { validator: { pubkey }, state: TransactionState.error, txHash: "0x01" },
    ];
    const controller = useTransactions({
      open: true,
      processTransaction,
      isConfirmed: false,
      checkStatus: mocks.refetch,
      confirmError: new Error("RPC offline"),
      sendError: null,
      txHash: "0x01",
      reset,
      setExpandedValidator: vi.fn(),
    });
    controller.handleRetry(pubkey);
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(processTransaction).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });

  it("accepts a speed-up but rejects cancellations and other replacements", async () => {
    for (const reason of ["repriced", "cancelled", "replaced"]) {
      mocks.receipt.mockImplementationOnce(async ({ onReplaced }) => {
        onReplaced({ reason, transaction: { hash: "0x02" } });
        return { transactionHash: "0x02", status: "success" };
      });
      const result = checkReceipt(1, "0x01");
      if (reason === "repriced") await expect(result).resolves.toBe("0x02");
      else await expect(result).rejects.toThrow(/cancelled or replaced/);
    }
    mocks.receipt.mockResolvedValueOnce({
      transactionHash: "0x01",
      status: "reverted",
    });
    await expect(checkReceipt(1, "0x01")).rejects.toThrow(/reverted/);
  });
});

describe("single request fee limits", () => {
  const key = `0x${"ab".repeat(48)}` as const;
  it("blocks fees above the exact approved amount on both paths", async () => {
    mocks.queue.mockResolvedValue({ fee: 11n });
    await useWithdraw(10n).sendWithdraw(key, "0");
    await useConsolidate(10n).sendConsolidate(key, key);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("allows a lower fee and sends the reviewed account and chain", async () => {
    mocks.queue.mockResolvedValue({ fee: 9n });
    await useWithdraw(10n).sendWithdraw(key, "0");
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        account: mocks.connection.address,
        chainId: 1,
        value: 9n,
      }),
      expect.any(Object),
    );
  });
});

describe("deposit dispatch", () => {
  const deposit = {
    fork_version: "00000000",
    pubkey: "ab".repeat(48),
    signature: "ab".repeat(96),
    withdrawal_credentials: "01" + "00".repeat(31),
    deposit_data_root: "00".repeat(32),
    amount: 32e9,
  };

  it("stops a new deposit on an existing key and keeps explicit top-ups working", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 404, headers: { "X-Cache": "BYPASS" } }),
      )
      .mockResolvedValueOnce(Response.json({ index: 1 }));
    vi.stubGlobal("fetch", fetch);
    await useDeposit().writeDeposit([deposit], "new");
    expect(mocks.send).not.toHaveBeenCalled();
    await useDeposit().writeDeposit([deposit], "topup");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mocks.send).toHaveBeenCalledOnce();
  });

  it("checks the live account again after a successful registry lookup", async () => {
    const fetch = vi.fn(async () => {
      mocks.connection.connector.getAccounts.mockResolvedValue(["0xother"]);
      return new Response(null, {
        status: 404,
        headers: { "X-Cache": "BYPASS" },
      });
    });
    vi.stubGlobal("fetch", fetch);
    await useDeposit().writeDeposit([deposit], "new");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mocks.connection.connector.getAccounts).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("offline broadcast", () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const transaction = {
    type: "eip1559",
    chainId: 1,
    nonce: 1,
    gas: 21000n,
    value: 10n,
    to: account.address,
    maxPriorityFeePerGas: 1n,
    maxFeePerGas: 2n,
  } as const;
  const unsignedSerialized = serializeTransaction(transaction);
  const offlineData = {
    transaction,
    unsignedSerialized,
    signingHash: keccak256(unsignedSerialized),
  };

  beforeEach(() => {
    mocks.connection.address = account.address;
    mocks.connection.connector.id = "offline";
    mocks.connection.connector.getAccounts.mockResolvedValue([account.address]);
  });

  it("rechecks the registry and network before sending signed bytes", async () => {
    const signed = await account.signTransaction(transaction);
    const { submitTransaction } = useOfflineTransaction();
    const verifyBeforeBroadcast = vi
      .fn()
      .mockRejectedValue(new Error("Already pending"));
    await expect(
      submitTransaction(signed, { ...offlineData, verifyBeforeBroadcast }),
    ).rejects.toThrow(/pending/);
    mocks.rpcChain.mockResolvedValue(560048);
    await expect(submitTransaction(signed, offlineData)).rejects.toThrow(
      /changed/,
    );
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("retains the locally computed transaction hash when broadcast times out", async () => {
    const signed = await account.signTransaction(transaction);
    mocks.broadcast.mockRejectedValue(new Error("timeout"));
    await expect(
      useOfflineTransaction().submitTransaction(signed, offlineData),
    ).rejects.toThrow(/timeout/);
    expect(mocks.setState).toHaveBeenCalledWith(keccak256(signed));
    expect(mocks.setState).toHaveBeenCalledBefore(mocks.broadcast);
    expect(mocks.broadcast).toHaveBeenCalledOnce();
  });
});
