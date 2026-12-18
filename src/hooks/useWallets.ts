import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAddress, type Address } from "viem";

import { sessionFetch } from "@/session";
import { apiError } from "@/utils/apiError";

export type Wallet = { address: Address; label: string };
export type Filter = Address | "all";
export type WalletView = {
  filter: Filter;
  select: (filter: Filter) => void;
  canTransact: boolean;
  switchOfflineSigner?: (address: Address) => void;
};

export function canTransactWith(address: Address | undefined, filter: Filter) {
  return !!address && filter.toLowerCase() === address.toLowerCase();
}

export function walletName({ address, label }: Wallet) {
  const short = `${address.slice(0, 6)}…${address.slice(-4)}`;
  return label ? `${label} · ${short}` : short;
}

export function walletOptions(
  saved: Wallet[],
  connected: Address,
  filter: Filter,
) {
  const options = new Map<string, Wallet>();
  // Keep the connected account available even if it hasn't been saved.
  options.set(connected.toLowerCase(), { address: connected, label: "" });
  for (const wallet of saved) options.set(wallet.address.toLowerCase(), wallet);
  // A different session may have removed the wallet being viewed.
  if (filter !== "all" && !options.has(filter.toLowerCase())) {
    options.set(filter.toLowerCase(), { address: filter, label: "" });
  }
  return Array.from(options.values());
}

const queryKey = ["saved-wallets"];
type Edit = { saveWallet: Wallet } | { removeWallet: Address };

async function walletsRequest(edit?: Edit): Promise<Wallet[]> {
  const response = await sessionFetch(
    "/api/state",
    edit
      ? {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(edit),
        }
      : undefined,
  );
  if (!response.ok) throw await apiError(response);
  const { wallets } = await response.json();
  if (
    !Array.isArray(wallets) ||
    !wallets.every((w) => isAddress(w?.address) && typeof w.label === "string")
  ) {
    throw new Error("Unable to read saved wallets.");
  }
  return wallets;
}

export function useWallets(enabled = true) {
  return useQuery({
    queryKey,
    queryFn: () => walletsRequest(),
    enabled,
    retry: false,
  });
}

export function useEditWallet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (edit: Edit) => walletsRequest(edit),
    onSuccess: async (wallets) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, wallets);
    },
  });
}
