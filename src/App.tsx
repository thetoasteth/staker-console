import { Box, Paper, Typography } from "@mui/material";
import CssBaseline from "@mui/material/CssBaseline";
import { Fragment, useEffect, useState } from "react";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import { useConnection } from "wagmi";
import "@/index.css";

import { ErrorSplash } from "@/components/ErrorSplash";
import { isAppConfigured } from "@/config/wagmi";
import ContextProvider from "@/context";
import { withErrorHandler } from "@/error-handling";
import Routes from "@/routes";
import Footer from "@/sections/Footer";
import Header from "@/sections/Header";
import Sidebar from "@/sections/Sidebar";
import { saveOfflineAddress } from "@/utils/offlineState";

import { ScrollToTop } from "./components/ScrollToTop/ScrollToTop";

const protectedRoutes = [
  "/deposit",
  "/topup",
  "/upgrade",
  "/consolidate",
  "/withdraw",
  "/exit",
];

function AppContent() {
  const { isConnected, isConnecting, isDisconnected } = useConnection();
  const location = useLocation();
  const navigate = useNavigate();
  const [hasConnected, setHasConnected] = useState<boolean>(false);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);
  const [redirectRoute, setRedirectRoute] = useState<string>("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsInitialized(true);
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (isConnected && !hasConnected) {
      setHasConnected(true);
    } else if (hasConnected && isDisconnected) {
      setHasConnected(false);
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
  }, [isConnecting, isConnected, location.pathname, navigate]);

  if (isConnecting || !isInitialized) {
    return null;
  }

  return (
    <Box id="root" className="flex h-dvh overflow-hidden">
      <Sidebar />
      <Box className="flex h-full grow flex-col justify-between overflow-hidden">
        <Header />
        <ScrollToTop>
          <Box className="flex h-full flex-col">
            <Box className="flex grow justify-center bg-[#171717]">
              <Box className="w-full max-w-[1400px] p-6">
                <Routes />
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
          Staker Console runs fully locally with no third-party providers. Set
          your self-hosted deposit-backend and local execution RPC URLs under{" "}
          <strong>Runtime variables</strong> in Pockets (or your environment),
          then restart the app:
        </Typography>

        <Box component="ul" className="mb-6 list-disc space-y-2 pl-6 text-sm">
          <li>
            <code>VITE_MAINNET_API_URL</code> and/or{" "}
            <code>VITE_HOODI_API_URL</code> — Base URL for your self-hosted{" "}
            <code>deposit-backend</code> service (required for at least one
            network).
          </li>
          <li>
            <code>MAINNET_RPC_URL</code> and/or <code>HOODI_RPC_URL</code> —
            Local execution client JSON-RPC URL (e.g.{" "}
            <code>http://host.docker.internal:8545</code>) used for simulations,
            queue fees, and offline signing. Optional when using a browser
            wallet that provides its own RPC.
          </li>
        </Box>

        <Typography variant="body2" className="text-gray-400">
          Once saved in Pockets under Runtime variables, restart the Pocket or
          reload this page.
        </Typography>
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
