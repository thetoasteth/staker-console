import { AccountBalanceWallet as WalletIcon, Close } from "@mui/icons-material";
import { Alert, Box, Button, IconButton, Typography } from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";
import { useChainId, useConnect, useConnectors, type Connector } from "wagmi";

import { OfflineConnector } from "@/config/OfflineConnector";
import { BaseDialog } from "@/modals/BaseDialog";
import { OfflineConnectModal } from "@/modals/OfflineConnect";
import { loadOfflineAddress, saveOfflineAddress } from "@/utils/offlineState";

export const ConnectWallet = () => {
  const {
    mutate: connect,
    isPending,
    error: connectError,
    reset: resetConnectError,
  } = useConnect();
  const connectors = useConnectors();
  const chainId = useChainId();

  const [showWalletModal, setShowWalletModal] = useState(false);
  const [showOfflineConnect, setShowOfflineConnect] = useState(false);
  const [previousAddress, setPreviousAddress] = useState<
    `0x${string}` | undefined
  >();
  const userInteractedRef = useRef(false);

  const hasWindowEthereum =
    typeof window !== "undefined" &&
    Boolean((window as Window & { ethereum?: unknown }).ethereum);

  // Prefer specific EIP-6963 discovered wallets over the generic injected fallback
  const availableWallets = useMemo(() => {
    const discovered = connectors.filter(
      (c) => c.id !== "injected" && c.id !== "offline",
    );
    if (discovered.length > 0) {
      return discovered;
    }
    if (hasWindowEthereum) {
      return connectors.filter((c) => c.id === "injected");
    }
    return [];
  }, [connectors, hasWindowEthereum]);

  useEffect(() => {
    let active = true;

    loadOfflineAddress().then((stored) => {
      if (active && stored && !userInteractedRef.current) {
        setPreviousAddress(stored);
        setShowOfflineConnect(true);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleOpenWalletModal = () => {
    userInteractedRef.current = true;
    resetConnectError();
    setShowWalletModal(true);
  };

  const handleOpenOfflineConnect = () => {
    userInteractedRef.current = true;
    setPreviousAddress(undefined);
    setShowOfflineConnect(true);
  };

  const handleCloseWalletModal = () => {
    setShowWalletModal(false);
    resetConnectError();
  };

  const handleConnectWallet = (connector: Connector) => {
    resetConnectError();
    connect(
      { connector },
      {
        onSuccess: () => {
          setShowWalletModal(false);
        },
      },
    );
  };

  const onOfflineConnectModalClose = (address: `0x${string}` | undefined) => {
    userInteractedRef.current = true;
    if (address) {
      connect({
        connector: OfflineConnector({
          address,
          defaultChainId: chainId,
        }),
      });

      void saveOfflineAddress(address);
    } else {
      void saveOfflineAddress(null);
    }

    setPreviousAddress(undefined);
    setShowOfflineConnect(false);
  };

  return (
    <Box className="flex min-h-full w-full items-center justify-center">
      <Box
        className="max-w-md px-6 text-center"
        sx={{
          marginTop: "-80px",
          animation: "fadeIn 0.6s ease-in",
          "@keyframes fadeIn": {
            from: { opacity: 0, transform: "translateY(20px)" },
            to: { opacity: 1, transform: "translateY(0)" },
          },
        }}
      >
        <Box
          className="mb-6 flex justify-center"
          sx={{
            animation: "float 3s ease-in-out infinite",
            "@keyframes float": {
              "0%, 100%": { transform: "translateY(0px)" },
              "50%": { transform: "translateY(-10px)" },
            },
          }}
        >
          <WalletIcon
            sx={{
              fontSize: 80,
              color: "#627EEA",
              filter: "drop-shadow(0 0 20px rgba(98, 126, 234, 0.5))",
            }}
          />
        </Box>
        <Typography
          variant="h4"
          className="mb-4 font-bold text-white"
          sx={{ fontSize: { xs: "1.75rem", md: "2.125rem" } }}
        >
          Connect Your Wallet
        </Typography>
        <Typography
          variant="body1"
          className="mb-8 text-gray-300"
          sx={{ fontSize: { xs: "0.95rem", md: "1.05rem" } }}
        >
          Connect a local browser wallet to access your validator dashboard,
          manage your stake, and monitor your Ethereum validators.
        </Typography>
        <Box className="mb-2 flex justify-center">
          <Button
            variant="contained"
            color="primary"
            size="large"
            startIcon={<WalletIcon />}
            onClick={handleOpenWalletModal}
          >
            Connect Wallet
          </Button>
        </Box>
        <Box className="mt-4">
          <Typography
            className="cursor-pointer text-sm"
            onClick={handleOpenOfflineConnect}
          >
            or specify an address for an offline signer
          </Typography>
        </Box>
      </Box>

      <BaseDialog open={showWalletModal} onClose={handleCloseWalletModal}>
        <Box className="mb-4 flex items-center justify-between border-b border-b-[#404040] px-6 py-4">
          <Box className="flex-1" />
          <Typography variant="h5" className="font-semibold text-white">
            Connect Local Wallet
          </Typography>
          <Box className="flex flex-1 justify-end">
            <IconButton
              className="text-secondaryText"
              onClick={handleCloseWalletModal}
            >
              <Close />
            </IconButton>
          </Box>
        </Box>

        <Box className="flex flex-col gap-3 p-4">
          {connectError && (
            <Alert severity="error">
              {connectError.message || "Failed to connect wallet"}
            </Alert>
          )}

          {availableWallets.length > 0 ? (
            availableWallets.map((connector) => (
              <Button
                key={connector.uid}
                variant="outlined"
                color="primary"
                size="large"
                fullWidth
                disabled={isPending}
                onClick={() => handleConnectWallet(connector)}
                className="flex items-center justify-start gap-3 py-3"
                sx={{ justifyContent: "flex-start", textTransform: "none" }}
              >
                {connector.icon ? (
                  <img
                    src={connector.icon}
                    alt=""
                    width={24}
                    height={24}
                    style={{ borderRadius: 4 }}
                  />
                ) : (
                  <WalletIcon fontSize="small" />
                )}
                <span>
                  {connector.id === "injected"
                    ? "Browser Wallet"
                    : connector.name}
                </span>
              </Button>
            ))
          ) : (
            <Typography className="text-sm text-gray-300">
              No local browser wallet extension was detected. Install a browser
              wallet (such as Rabby, Frame, or MetaMask) or use an offline
              signer address below.
            </Typography>
          )}

          <Box className="mt-2 border-t border-t-[#404040] pt-3">
            <Button
              variant="text"
              color="secondary"
              fullWidth
              onClick={() => {
                handleCloseWalletModal();
                handleOpenOfflineConnect();
              }}
            >
              Use Offline Signer Address
            </Button>
          </Box>
        </Box>
      </BaseDialog>

      <OfflineConnectModal
        open={showOfflineConnect}
        onClose={onOfflineConnectModalClose}
        initialAddress={previousAddress}
      />
    </Box>
  );
};
