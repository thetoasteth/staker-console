import {
  AccountBalanceWalletOutlined,
  Add,
  DeleteOutlined,
  EditOutlined,
  InfoOutlined,
} from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { isAddress, type Address } from "viem";
import { useConnection } from "wagmi";

import {
  useEditWallet,
  walletName,
  type Filter,
  type Wallet,
  type WalletView,
} from "@/hooks/useWallets";
import { OFFLINE_SIGNER_TOOLTIP } from "@/utils/offlineState";

const MAX_LABEL_LENGTH = 24;

type Props = {
  connected: Address;
  options: Wallet[];
  saved: Wallet[];
  view: WalletView;
};

export function WalletControls({ connected, options, saved, view }: Props) {
  const { connector } = useConnection();
  const [open, setOpen] = useState(false);
  const { filter, select, canTransact } = view;
  const offline = connector?.id === "offline";
  return (
    <>
      <Box className="flex flex-wrap items-center gap-3">
        <TextField
          select
          size="small"
          label="Wallet filter"
          sx={{
            width: 320,
            maxWidth: "100%",
            bgcolor: "background.paper",
            "& .MuiSelect-icon": { color: "text.secondary" },
          }}
          value={filter.toLowerCase()}
          onChange={(event) => select(event.target.value as Filter)}
        >
          <MenuItem value="all">All wallets ({options.length})</MenuItem>
          {options.map((wallet) => (
            <MenuItem
              key={wallet.address}
              value={wallet.address.toLowerCase()}
              title={wallet.address}
            >
              {walletName(wallet)}
              {wallet.address.toLowerCase() === connected.toLowerCase()
                ? offline
                  ? " · Offline signer"
                  : " · Connected"
                : ""}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="outlined"
          color="secondary"
          startIcon={<AccountBalanceWalletOutlined />}
          onClick={() => setOpen(true)}
        >
          Manage wallets
        </Button>
      </Box>
      {open && (
        <WalletManager
          connected={connected}
          offline={offline}
          saved={saved}
          view={view}
          onClose={() => setOpen(false)}
        />
      )}
      {!canTransact && (
        <Alert
          severity="info"
          className="w-full bg-background text-white"
          variant="outlined"
          action={
            filter !== "all" && offline ? (
              <Button
                color="inherit"
                onClick={() => view.switchOfflineSigner?.(filter)}
              >
                Use as offline signer
              </Button>
            ) : undefined
          }
        >
          {filter === "all" ? (
            "This combined view is read-only. Select one wallet to manage validators."
          ) : offline ? (
            <>
              Viewing <code className="break-all">{filter}</code> only. Switch
              the active offline signer to prepare transactions for this
              address.
            </>
          ) : (
            "Read-only view. Select the matching account in your browser wallet to enable transactions."
          )}
        </Alert>
      )}
    </>
  );
}

function WalletManager({
  connected,
  offline,
  saved,
  view,
  onClose,
}: Omit<Props, "options"> & { offline: boolean; onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<Address>();
  const edit = useEditWallet();
  const exists = (address: string) =>
    saved.some((w) => w.address.toLowerCase() === address.toLowerCase());
  const duplicate = !editing && exists(address);
  const labelTooLong = label.length > MAX_LABEL_LENGTH;
  const canSave =
    isAddress(address) && !duplicate && !labelTooLong && !edit.isPending;
  function fill(address = "", label = "", editing = false) {
    setAddress(address);
    setLabel(label);
    setEditing(editing);
    setRemoving(undefined);
    edit.reset();
  }
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      sx={{
        "& .MuiOutlinedInput-notchedOutline": {
          borderColor: "rgba(255,255,255,.35)",
        },
      }}
      onClose={edit.isPending ? undefined : onClose}
    >
      <DialogTitle>Manage wallets</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          Saved addresses and labels are shared across this Pocket.{" "}
          {offline
            ? "Adding an address does not change the active offline signer."
            : "Adding an address does not connect it."}
        </Typography>
        <Box className="my-4 max-h-60 overflow-y-auto">
          {saved.map((wallet) => {
            const isActive =
              wallet.address.toLowerCase() === connected.toLowerCase();
            return (
              <Box
                key={wallet.address}
                className="flex items-center gap-1 border-b border-divider py-3"
              >
                <Box className="min-w-0 grow">
                  <Typography className="flex flex-wrap items-center gap-1.5 break-all">
                    <span>{wallet.label || "Unlabeled"}</span>
                    {isActive &&
                      (offline ? (
                        <Tooltip arrow title={OFFLINE_SIGNER_TOOLTIP}>
                          <span className="inline-flex cursor-help items-center gap-1 rounded bg-[#333333] px-1.5 py-0.5 text-xs text-secondaryText">
                            Offline signer
                            <InfoOutlined sx={{ fontSize: 13 }} />
                          </span>
                        </Tooltip>
                      ) : (
                        <span className="text-secondaryText">· Connected</span>
                      ))}
                  </Typography>
                  <code className="block break-all text-xs text-secondaryText">
                    {wallet.address}
                  </code>
                </Box>
                {removing === wallet.address ? (
                  <>
                    <Button
                      disabled={edit.isPending}
                      onClick={() => setRemoving(undefined)}
                    >
                      Cancel
                    </Button>
                    <Button
                      disabled={edit.isPending}
                      color="error"
                      onClick={() =>
                        edit.mutate(
                          { removeWallet: wallet.address },
                          {
                            onSuccess: () => {
                              if (
                                view.filter.toLowerCase() ===
                                wallet.address.toLowerCase()
                              )
                                view.select(connected);
                              fill();
                            },
                          },
                        )
                      }
                    >
                      Remove
                    </Button>
                  </>
                ) : (
                  <>
                    {offline && !isActive && view.switchOfflineSigner && (
                      <Button
                        size="small"
                        color="secondary"
                        disabled={edit.isPending}
                        onClick={() =>
                          view.switchOfflineSigner?.(wallet.address)
                        }
                        sx={{ textTransform: "none", whiteSpace: "nowrap" }}
                      >
                        Use as signer
                      </Button>
                    )}
                    <IconButton
                      color="secondary"
                      aria-label={`Edit ${walletName(wallet)}`}
                      disabled={edit.isPending}
                      onClick={() => fill(wallet.address, wallet.label, true)}
                    >
                      <EditOutlined fontSize="small" />
                    </IconButton>
                    <IconButton
                      color="secondary"
                      aria-label={`Remove ${walletName(wallet)}`}
                      disabled={edit.isPending}
                      onClick={() => setRemoving(wallet.address)}
                    >
                      <DeleteOutlined fontSize="small" />
                    </IconButton>
                  </>
                )}
              </Box>
            );
          })}
        </Box>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSave) return;
            edit.mutate(
              { saveWallet: { address, label } },
              {
                onSuccess: () => {
                  fill();
                  if (
                    !editing &&
                    address.toLowerCase() !== connected.toLowerCase()
                  ) {
                    view.select("all");
                    onClose();
                  }
                },
              },
            );
          }}
        >
          <Box className="flex flex-wrap items-center justify-between">
            <Typography variant="subtitle1">
              {editing ? "Edit label" : "Add wallet"}
            </Typography>
            {!editing && !exists(connected) && (
              <Button
                size="small"
                color="secondary"
                onClick={() => fill(connected)}
              >
                {offline
                  ? "Use active signer address"
                  : "Use connected address"}
              </Button>
            )}
          </Box>
          <TextField
            size="small"
            label="Withdrawal address"
            placeholder="0x…"
            value={address}
            disabled={editing || edit.isPending}
            onChange={(event) => setAddress(event.target.value.trim())}
            error={duplicate || (!!address && !isAddress(address))}
            helperText={
              duplicate
                ? "Already saved. Edit the existing label above."
                : address && !isAddress(address)
                  ? "Enter a valid Ethereum address."
                  : undefined
            }
          />
          <TextField
            size="small"
            label="Label (optional)"
            value={label}
            disabled={edit.isPending}
            onChange={(event) => setLabel(event.target.value)}
            error={labelTooLong}
            helperText={
              labelTooLong
                ? `Shorten this label to ${MAX_LABEL_LENGTH} characters or fewer to save changes.`
                : `${label.length}/${MAX_LABEL_LENGTH} characters`
            }
            slotProps={{ htmlInput: { maxLength: MAX_LABEL_LENGTH } }}
          />
          {edit.error && <Alert severity="error">{edit.error.message}</Alert>}
          <Box className="flex justify-end gap-2">
            {editing && (
              <Button disabled={edit.isPending} onClick={() => fill()}>
                Cancel
              </Button>
            )}
            <Button
              variant="contained"
              type="submit"
              disabled={!canSave}
              startIcon={editing ? undefined : <Add />}
            >
              {editing ? "Save label" : "Add wallet"}
            </Button>
          </Box>
        </form>
      </DialogContent>
      <DialogActions>
        <Button color="secondary" disabled={edit.isPending} onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
