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
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import React, { useEffect, useState } from "react";
import { BaseError, type Address } from "viem";
import { useConnection, useDisconnect, useSwitchChain } from "wagmi";

import { OfflineSignerBadge } from "@/components/OfflineSignerBadge/OfflineSignerBadge";
import { PocketsEditionBadge } from "@/components/PocketsBrand";
import { Network } from "@/config/networks";
import { runtimeConfig } from "@/config/runtimeConfig";
import { networks } from "@/config/wagmi";
import { useConnectedBalance } from "@/hooks/useConnectedBalance";
import { useWallets, walletOptions } from "@/hooks/useWallets";
import { lockConsole } from "@/session";
import {
  OFFLINE_SIGNER_TOOLTIP,
  saveOfflineAddress,
} from "@/utils/offlineState";

const shortenAddress = (addr: string): string =>
  `${addr.slice(0, 6)}…${addr.slice(-4)}`;

type CopyAddressProps = {
  address: Address;
  onCopyFailed: (address: Address) => void;
};

function useAddressCopy({ address, onCopyFailed }: CopyAddressProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const copy = async (event: React.MouseEvent) => {
    // A copy button inside a signer row must never select the signer.
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setCopied(false);
      onCopyFailed(address);
    }
  };
  return { copied, copy };
}

// Key this item by address so a pending clipboard write can only confirm its own wallet.
function CopyAddressMenuItem({
  address,
  onCopyFailed,
  ...props
}: CopyAddressProps & React.ComponentProps<typeof MenuItem>) {
  const { copied, copy } = useAddressCopy({ address, onCopyFailed });
  return (
    <MenuItem {...props} onClick={copy}>
      <ListItemIcon>
        {copied ? <Check fontSize="small" /> : <ContentCopy fontSize="small" />}
      </ListItemIcon>
      <ListItemText>{copied ? "Copied!" : "Copy Address"}</ListItemText>
    </MenuItem>
  );
}

function CopyAddressIconButton({
  address,
  onCopyFailed,
  label,
}: CopyAddressProps & { label?: string }) {
  const { copied, copy } = useAddressCopy({ address, onCopyFailed });

  return (
    <Tooltip title={copied ? "Copied!" : "Copy address"}>
      <IconButton
        size="small"
        edge="end"
        className="ml-2 shrink-0 text-secondaryText hover:text-white"
        aria-label={copied ? "Copied address" : `Copy ${label || address}`}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={copy}
      >
        {copied ? (
          <Check fontSize="small" color="primary" />
        ) : (
          <ContentCopy fontSize="small" />
        )}
      </IconButton>
    </Tooltip>
  );
}

type HeaderProps = {
  onSwitchOfflineSigner?: (address: Address) => void;
};

const Header: React.FC<HeaderProps> = ({ onSwitchOfflineSigner }) => {
  const { address, chainId, connector, isConnected } = useConnection();
  const { mutate: switchChain } = useSwitchChain();
  const { mutate: disconnect } = useDisconnect();
  const { data: saved = [] } = useWallets(isConnected);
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

  const [manualCopyAddress, setManualCopyAddress] = useState<Address>();
  const showManualCopy = (target: Address) => {
    setAccountMenuAnchor(null);
    setManualCopyAddress(target);
  };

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
  const activeLabel = address
    ? saved.find((w) => w.address.toLowerCase() === address.toLowerCase())
        ?.label
    : undefined;
  const signerOptions =
    isOfflineWallet && address ? walletOptions(saved, address, address) : [];

  const handleSelectNetwork = (targetChainId: number) => {
    setNetworkMenuAnchor(null);
    if (targetChainId !== chainId) {
      switchChain({ chainId: targetChainId });
    }
  };

  const handleDisconnect = () => {
    setAccountMenuAnchor(null);
    void saveOfflineAddress(null);
    disconnect();
  };

  const handleSwitchOfflineSigner = (nextAddress: Address) => {
    setAccountMenuAnchor(null);
    onSwitchOfflineSigner?.(nextAddress);
  };

  const formattedBalance = balanceError
    ? "Balance unavailable"
    : balanceLoading
      ? "…"
      : `${balance.decimalPlaces(4).toString()} ETH`;

  return (
    <Box className="flex h-16 items-center justify-between border-b border-divider bg-[#171717] px-1 sm:px-3">
      <Box
        className={
          isConnected
            ? "hidden items-center gap-3.5 md:flex"
            : "flex items-center gap-3.5"
        }
      >
        <Typography variant="h6" className="font-thin max-lg:text-base">
          Staker Console
        </Typography>
        <PocketsEditionBadge
          size="xs"
          className={isConnected ? "max-xl:hidden" : "max-sm:hidden"}
        />
      </Box>
      <Box className="flex grow items-center justify-end gap-1 sm:gap-2 lg:gap-3 max-sm:[&>button]:px-1 max-sm:[&>button]:text-xs">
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
                  color={isOfflineWallet ? "secondary" : "primary"}
                  size="small"
                  endIcon={<ExpandMore />}
                  onClick={(e) => setAccountMenuAnchor(e.currentTarget)}
                  sx={{
                    textTransform: "none",
                    ...(isOfflineWallet && {
                      borderColor: "rgba(255,255,255,0.28)",
                      color: "text.primary",
                      "&:hover": {
                        borderColor: "rgba(255,255,255,0.5)",
                      },
                    }),
                  }}
                >
                  <Box className="flex items-center gap-2 whitespace-nowrap">
                    <span className="hidden md:inline">{formattedBalance}</span>
                    <span className="hidden opacity-50 md:inline">|</span>
                    {activeLabel && (
                      <>
                        <span
                          className="hidden max-w-[140px] truncate lg:block"
                          title={activeLabel}
                        >
                          {activeLabel}
                        </span>
                        <span className="hidden opacity-50 lg:inline">·</span>
                      </>
                    )}
                    <span>{shortenAddress(address)}</span>
                    {isOfflineWallet && (
                      <OfflineSignerBadge
                        className="max-sm:hidden"
                        menuOpen={Boolean(accountMenuAnchor)}
                      />
                    )}
                  </Box>
                </Button>
                <Menu
                  anchorEl={accountMenuAnchor}
                  open={Boolean(accountMenuAnchor)}
                  onClose={() => setAccountMenuAnchor(null)}
                >
                  <Typography variant="body2" className="px-4 py-2 md:hidden">
                    {formattedBalance}
                  </Typography>
                  {isOfflineWallet && (
                    <Box className="max-w-xs px-4 py-2">
                      <Typography
                        variant="caption"
                        className="block font-medium text-white"
                      >
                        Offline signer
                      </Typography>
                      <Typography
                        variant="caption"
                        className="block text-secondaryText"
                      >
                        {OFFLINE_SIGNER_TOOLTIP}
                      </Typography>
                    </Box>
                  )}
                  {isOfflineWallet && <Divider />}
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
                  {signerOptions.length > 1 && onSwitchOfflineSigner ? (
                    [
                      <Typography
                        key="offline-signer-heading"
                        variant="caption"
                        className="block px-4 pb-1 pt-2 uppercase tracking-wider text-secondaryText"
                      >
                        Switch offline signer
                      </Typography>,
                      ...signerOptions.map((wallet) => {
                        const isActive =
                          wallet.address.toLowerCase() ===
                          address.toLowerCase();
                        return (
                          <MenuItem
                            key={wallet.address}
                            selected={isActive}
                            title={wallet.address}
                            onClick={() =>
                              handleSwitchOfflineSigner(wallet.address)
                            }
                          >
                            <ListItemIcon>
                              {isActive ? (
                                <Check fontSize="small" color="primary" />
                              ) : (
                                <Box className="w-5" />
                              )}
                            </ListItemIcon>
                            <ListItemText
                              primary={
                                wallet.label || shortenAddress(wallet.address)
                              }
                              secondary={
                                wallet.label
                                  ? shortenAddress(wallet.address)
                                  : undefined
                              }
                            />
                            <CopyAddressIconButton
                              address={wallet.address}
                              label={wallet.label}
                              onCopyFailed={showManualCopy}
                            />
                          </MenuItem>
                        );
                      }),
                    ]
                  ) : (
                    <CopyAddressMenuItem
                      key={address}
                      address={address}
                      onCopyFailed={showManualCopy}
                    />
                  )}
                  <Divider />
                  <MenuItem onClick={handleDisconnect}>
                    <ListItemIcon>
                      <Logout fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>
                      {isOfflineWallet ? "Exit offline signer" : "Disconnect"}
                    </ListItemText>
                  </MenuItem>
                </Menu>
              </>
            )}
          </>
        )}
        <Dialog
          open={!!manualCopyAddress}
          onClose={() => setManualCopyAddress(undefined)}
        >
          <DialogTitle>Copy wallet address manually</DialogTitle>
          <DialogContent>
            <Typography role="alert">
              Clipboard access failed. Select and copy the address below.
            </Typography>
            <code className="mt-3 block select-all break-all">
              {manualCopyAddress}
            </code>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setManualCopyAddress(undefined)}>
              Done
            </Button>
          </DialogActions>
        </Dialog>
        <Tooltip title="Lock console">
          <IconButton
            size="small"
            color="inherit"
            className="shrink-0"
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
