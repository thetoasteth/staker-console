import { Alert, Box, LinearProgress, Typography } from "@mui/material";
import type { Address } from "viem";
import { useConnection } from "wagmi";

import { ConnectWallet } from "@/components/ConnectWallet";
import { DashboardValidatorsTable } from "@/components/DashboardValidatorsTable";
import { Meta } from "@/components/Meta";
import { MetricCard } from "@/components/MetricCard";
import { PendingBalanceCard } from "@/components/PendingBalanceCard";
import { PqRegistrationNotice } from "@/components/PqRegistrationNotice";
import { useDashboardValidators } from "@/hooks/useValidators";
import {
  useWallets,
  walletName,
  walletOptions,
  type WalletView,
} from "@/hooks/useWallets";

import { WalletControls } from "./WalletControls";

function Portfolio({
  connected,
  view,
}: {
  connected: Address;
  view: WalletView;
}) {
  const { data: saved = [], error, isPending } = useWallets();
  const options = walletOptions(saved, connected, view.filter);
  const addresses =
    view.filter === "all" ? options.map((w) => w.address) : [view.filter];
  const { data, errors, pending, ready } = useDashboardValidators(addresses);
  const loading = pending || (isPending && view.filter === "all");
  const incomplete =
    ready !== addresses.length || (view.filter === "all" && !!error);
  const wallets = new Map(options.map((w) => [w.address.toLowerCase(), w]));
  return (
    <>
      <Box className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <Typography variant="h4" className="font-bold text-white">
          Dashboard
        </Typography>
        <WalletControls
          connected={connected}
          saved={saved}
          options={options}
          view={view}
        />
      </Box>
      {view.canTransact && (
        <Box className="mb-6">
          <PqRegistrationNotice role="validator" />
        </Box>
      )}
      {error && (
        <Alert
          severity="error"
          variant="filled"
          className="mb-4 bg-error/50 text-white"
        >
          Saved wallets unavailable. {error.message}
        </Alert>
      )}
      {loading && (
        <LinearProgress aria-label="Loading wallets" className="mb-4" />
      )}
      {errors.map(({ address, message }) => (
        <Alert
          severity="error"
          key={address}
          variant="filled"
          className="mb-4 bg-error/50 text-white"
        >
          <strong>{walletName(wallets.get(address.toLowerCase())!)}</strong> —{" "}
          {message}
        </Alert>
      ))}
      {!!ready && incomplete && !loading && (
        <Alert
          severity="warning"
          variant="outlined"
          className="mb-4 text-white"
        >
          Partial totals include only the wallets that loaded.
        </Alert>
      )}
      <Box className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <MetricCard
          title="Total Staked Balance"
          value={ready ? data.totalBalance.toFixed(4) : "—"}
          subtitle={
            view.filter === "all"
              ? `Across ${ready} of ${addresses.length} wallets`
              : "Across this wallet’s validators"
          }
        />
        <MetricCard
          title="Active Validators"
          value={ready ? String(data.activeValidatorCount) : "—"}
          subtitle="Currently performing duties"
        />
        <PendingBalanceCard data={ready ? data : undefined} />
      </Box>
      <DashboardValidatorsTable
        data={data}
        wallets={wallets}
        canTransact={view.canTransact}
        emptyMessage={
          loading
            ? "Loading validators…"
            : incomplete
              ? "Some validator data is unavailable."
              : "No validators found for this selection."
        }
      />
    </>
  );
}

export default function Dashboard({ view }: { view: WalletView }) {
  const { isConnected, address } = useConnection();
  return (
    <>
      <Meta title="Dashboard" />
      {isConnected && address ? (
        <Portfolio connected={address} view={view} />
      ) : (
        <ConnectWallet />
      )}
    </>
  );
}
