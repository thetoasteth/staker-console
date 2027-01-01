import { Box, Button, Paper, Typography } from "@mui/material";
import CssBaseline from "@mui/material/CssBaseline";
import { Fragment, useEffect, useState } from "react";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import type { Address } from "viem";
import { useChainId, useConnection } from "wagmi";
import "@/index.css";

import { ErrorSplash } from "@/components/ErrorSplash";
import { hasLocalRpc, isAppConfigured, networks } from "@/config/wagmi";
import ContextProvider from "@/context";
import { SelectedValidatorProvider } from "@/context/SelectedValidatorContext";
import { withErrorHandler } from "@/error-handling";
import { canTransactWith, type Filter } from "@/hooks/useWallets";
import Routes from "@/routes";
import Footer from "@/sections/Footer";
import Header from "@/sections/Header";
import Sidebar from "@/sections/Sidebar";
import { lockConsole } from "@/session";
import { saveOfflineAddress } from "@/utils/offlineState";

import { ScrollToTop } from "./components/ScrollToTop/ScrollToTop";

const protectedRoutes = [
  "/deposit",
  "/topup",
  "/upgrade",
  "/consolidate",
  "/withdraw",
  "/exit",
  "/builders",
  "/pq-registration",
  "/builders/pq-registration",
];

function AppContent() {
  const { isConnected, isDisconnected, address, chainId, connector } =
    useConnection();
  const [watch, setWatch] = useState<Filter>();
  const filter = watch ?? address ?? "all";
  const canTransact = isConnected && canTransactWith(address, filter);
  const select = (value: Filter) =>
    setWatch(canTransactWith(address, value) ? undefined : value);
  const switchOfflineSigner =
    connector?.id === "offline"
      ? (nextAddress: Address) => {
          if (address?.toLowerCase() !== nextAddress.toLowerCase()) {
            connector.onAccountsChanged([nextAddress]);
            void saveOfflineAddress(nextAddress);
          }
          setWatch(undefined);
        }
      : undefined;
  const configuredChain = useChainId();
  const supported =
    chainId === configuredChain && networks.some((n) => n.id === chainId);
  const requiresRpc =
    connector?.id === "offline" && !hasLocalRpc(configuredChain);
  const location = useLocation();
  const navigate = useNavigate();
  const [hasConnected, setHasConnected] = useState<boolean>(false);
  const [redirectRoute, setRedirectRoute] = useState<string>("");

  useEffect(() => {
    if (isConnected && !hasConnected) {
      setHasConnected(true);
    } else if (hasConnected && isDisconnected) {
      setHasConnected(false);
      setWatch(undefined);
      void saveOfflineAddress(null);
    }
  }, [isConnected, hasConnected, isDisconnected]);

  useEffect(() => {
    if (isConnected && protectedRoutes.includes(redirectRoute)) {
      setRedirectRoute("");
      navigate(redirectRoute, { replace: true });
    }
  }, [isConnected, redirectRoute, navigate]);

  useEffect(() => {
    if (location.pathname === "/") {
      navigate("/dashboard", { replace: true });
    }
  }, [location, navigate]);

  useEffect(() => {
    const isProtectedRoute = protectedRoutes.includes(location.pathname);

    if (!isConnected && isProtectedRoute) {
      setRedirectRoute(location.pathname);
      navigate("/dashboard", { replace: true });
    }
  }, [isConnected, location.pathname, navigate]);

  return (
    <Box id="root" className="flex h-dvh overflow-hidden">
      <Sidebar canTransact={canTransact} />
      <Box className="flex h-full grow flex-col justify-between overflow-hidden">
        <Header onSwitchOfflineSigner={switchOfflineSigner} />
        <ScrollToTop>
          <Box className="flex h-full flex-col">
            <Box className="flex grow justify-center bg-[#171717]">
              <Box className="w-full max-w-[1400px] p-6">
                {isConnected && (!supported || requiresRpc) ? (
                  <Typography role="alert">
                    {!supported
                      ? "Switch your wallet to a configured network to continue."
                      : "Offline wallets require a local execution RPC for this network. Configure it and restart the console."}
                  </Typography>
                ) : (
                  <SelectedValidatorProvider
                    key={`${connector?.uid}:${chainId}:${address}:${filter}`}
                  >
                    <Routes
                      view={{
                        filter,
                        select,
                        canTransact,
                        switchOfflineSigner,
                      }}
                    />
                  </SelectedValidatorProvider>
                )}
              </Box>
            </Box>

            <Footer />
          </Box>
        </ScrollToTop>
      </Box>
    </Box>
  );
}

function ConfigurationNotice() {
  return (
    <Box className="flex min-h-dvh items-center justify-center bg-[#171717] p-6">
      <Paper className="max-w-xl p-8">
        <Typography variant="h5" component="h1" className="mb-4 font-semibold">
          Configure Your Local Ethereum Endpoints
        </Typography>

        <Typography className="mb-4 text-gray-300">
          Staker Console runs fully locally with no third-party providers. Point
          it at your own Ethereum Beacon and Execution nodes under{" "}
          <strong>Runtime variables</strong> in Pockets (or your environment),
          then restart the app:
        </Typography>

        <Box component="ul" className="mb-6 list-disc space-y-2 pl-6 text-sm">
          <li>
            <code>MAINNET_BEACON_URL</code> and/or <code>HOODI_BEACON_URL</code>{" "}
            — Local Beacon Node REST API URL (e.g.{" "}
            <code>http://host.docker.internal:5052</code>). Starts the matching
            Compose <code>deposit-backend</code> service. Your beacon node must
            allow full state reads at{" "}
            <code>/eth/v2/debug/beacon/states/&#123;slot&#125;</code>.
          </li>
          <li>
            <code>MAINNET_RPC_URL</code> and/or <code>HOODI_RPC_URL</code> —
            Local Execution Client JSON-RPC URL (e.g.{" "}
            <code>http://host.docker.internal:8545</code>) used for simulations,
            queue fees, and offline signing. Optional when using a browser
            wallet that provides its own RPC.
          </li>
          <li>
            <code>VITE_MAINNET_API_URL</code> / <code>VITE_HOODI_API_URL</code>{" "}
            — Optional override if you already run an external{" "}
            <code>deposit-backend</code> service.
          </li>
        </Box>

        <Typography variant="body2" className="text-gray-400">
          After saving runtime variables in Pockets, restart the Pocket and
          reload this page.
        </Typography>
        <Button onClick={lockConsole}>Lock console</Button>
      </Paper>
    </Box>
  );
}

function App() {
  if (!isAppConfigured) {
    return (
      <Fragment>
        <CssBaseline />
        <ConfigurationNotice />
      </Fragment>
    );
  }

  return (
    <Fragment>
      <CssBaseline />
      <ContextProvider>
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
      </ContextProvider>
    </Fragment>
  );
}

export default withErrorHandler(App, ErrorSplash);
