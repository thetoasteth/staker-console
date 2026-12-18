"use client";

import {
  Check,
  ContentCopy,
  ExpandMore,
  LockOutlined,
  Logout,
} from "@mui/icons-material";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import React, { useEffect, useState } from "react";
import { BaseError } from "viem";
import { useConnection, useDisconnect, useSwitchChain } from "wagmi";

import { PocketsEditionBadge } from "@/components/PocketsBrand";
import { Network } from "@/config/networks";
import { runtimeConfig } from "@/config/runtimeConfig";
import { networks } from "@/config/wagmi";
import { useConnectedBalance } from "@/hooks/useConnectedBalance";
import { lockConsole } from "@/session";

const shortenAddress = (addr: string): string =>
  `${addr.slice(0, 6)}…${addr.slice(-4)}`;

const Header: React.FC = () => {
  const { address, chainId, connector, isConnected } = useConnection();
  const { mutate: switchChain } = useSwitchChain();
  const { mutate: disconnect } = useDisconnect();
  const {
    balance,
    isLoading: balanceLoading,
    error: balanceError,
  } = useConnectedBalance();

  const [loaded, setLoaded] = useState<boolean>(false);
  const [networkMenuAnchor, setNetworkMenuAnchor] =
    useState<null | HTMLElement>(null);
  const [accountMenuAnchor, setAccountMenuAnchor] =
    useState<null | HTMLElement>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Checks if the network has changed and will redirect the user to a domain-specific URL if
  // provided via env. We also have to check this network isn't selected on app initialization
  // to prevent immediate redirect.
  useEffect(() => {
    if (!chainId) {
      return;
    }

    if (Network.Hoodi === chainId && runtimeConfig.hoodiAppUrl) {
      if (loaded) {
        window.location.href = runtimeConfig.hoodiAppUrl;
      } else {
        switchChain({ chainId: Network.Mainnet });
      }
    } else if (Network.Mainnet === chainId && runtimeConfig.mainnetAppUrl) {
      if (loaded) {
        window.location.href = runtimeConfig.mainnetAppUrl;
      } else {
        switchChain({ chainId: Network.Hoodi });
      }
    } else {
      setLoaded(true);
    }
    // eslint-disable-next-line @eslint-react/exhaustive-deps -- this effect performs a hard redirect, so it must run only on a chainId/loaded change and never on a switchChain identity change
  }, [chainId, loaded]);

  const activeNetwork = networks.find((n) => n.id === chainId);
  const activeNetworkLabel = activeNetwork?.name ?? `Chain ${chainId ?? ""}`;
  const isOfflineWallet = connector?.id === "offline";

  const handleSelectNetwork = (targetChainId: number) => {
    setNetworkMenuAnchor(null);
    if (targetChainId !== chainId) {
      switchChain({ chainId: targetChainId });
    }
  };

  const handleCopyAddress = async () => {
    if (!address) {
      return;
    }
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDisconnect = () => {
    setAccountMenuAnchor(null);
    disconnect();
  };

  const formattedBalance = balanceError
    ? "Balance unavailable"
    : balanceLoading
      ? "…"
      : `${balance.decimalPlaces(4).toString()} ETH`;

  return (
    <Box className="flex h-16 items-center justify-between border-b border-divider bg-[#171717] px-3">
      <Box className="flex items-center gap-3.5">
        <Typography variant="h6" className="font-thin">
          Staker Console
        </Typography>
        <PocketsEditionBadge size="xs" />
      </Box>
      <Box className="flex items-center gap-3">
        {isConnected && (
          <>
            <Button
              variant="outlined"
              color="secondary"
              size="small"
              endIcon={
                networks.length > 1 || !activeNetwork ? (
                  <ExpandMore />
                ) : undefined
              }
              onClick={
                networks.length > 1 || !activeNetwork
                  ? (e) => setNetworkMenuAnchor(e.currentTarget)
                  : undefined
              }
              sx={{
                textTransform: "none",
                cursor:
                  networks.length > 1 || !activeNetwork ? "pointer" : "default",
              }}
            >
              {activeNetworkLabel}
            </Button>
            <Menu
              anchorEl={networkMenuAnchor}
              open={Boolean(networkMenuAnchor)}
              onClose={() => setNetworkMenuAnchor(null)}
            >
              {networks.map((network) => (
                <MenuItem
                  key={network.id}
                  selected={network.id === chainId}
                  onClick={() => handleSelectNetwork(network.id)}
                >
                  <ListItemText>{network.name}</ListItemText>
                </MenuItem>
              ))}
            </Menu>

            {address && (
              <>
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  endIcon={<ExpandMore />}
                  onClick={(e) => setAccountMenuAnchor(e.currentTarget)}
                  sx={{ textTransform: "none" }}
                >
                  <Box className="flex items-center gap-2">
                    <span>{formattedBalance}</span>
                    <span className="opacity-50">|</span>
                    <span>{shortenAddress(address)}</span>
                    {isOfflineWallet && (
                      <span className="rounded bg-[#333333] px-1.5 py-0.5 text-xs">
                        Offline
                      </span>
                    )}
                  </Box>
                </Button>
                <Menu
                  anchorEl={accountMenuAnchor}
                  open={Boolean(accountMenuAnchor)}
                  onClose={() => setAccountMenuAnchor(null)}
                >
                  {balanceError && (
                    <Typography
                      role="alert"
                      className="max-w-sm p-3 break-words"
                      variant="body2"
                      color="error"
                    >
                      {balanceError instanceof BaseError
                        ? balanceError.details || balanceError.shortMessage
                        : "Unable to load the wallet balance."}
                    </Typography>
                  )}
                  <MenuItem onClick={handleCopyAddress}>
                    <ListItemIcon>
                      {copied ? (
                        <Check fontSize="small" />
                      ) : (
                        <ContentCopy fontSize="small" />
                      )}
                    </ListItemIcon>
                    <ListItemText>
                      {copied ? "Copied!" : "Copy Address"}
                    </ListItemText>
                  </MenuItem>
                  <Divider />
                  <MenuItem onClick={handleDisconnect}>
                    <ListItemIcon>
                      <Logout fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>Disconnect</ListItemText>
                  </MenuItem>
                </Menu>
              </>
            )}
          </>
        )}
        <Tooltip title="Lock console">
          <IconButton
            size="small"
            color="inherit"
            aria-label="Lock console"
            onClick={lockConsole}
          >
            <LockOutlined fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
};

export default Header;
