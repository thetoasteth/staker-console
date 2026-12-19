import { Close } from "@mui/icons-material";
import {
  Box,
  Button,
  IconButton,
  MenuItem,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import { isAddress } from "viem";

import { Input } from "@/components/Input";
import { useWallets, walletName } from "@/hooks/useWallets";
import { BaseDialog } from "@/modals/BaseDialog";

interface OfflineConnectModalProps {
  open: boolean;
  onClose: (address: `0x${string}` | undefined) => void;
  initialAddress?: `0x${string}`;
}

export const OfflineConnectModal = ({
  open,
  onClose,
  initialAddress,
}: OfflineConnectModalProps) => {
  const { data: wallets } = useWallets(open);
  const [address, setAddress] = useState<string>("");
  useEffect(() => {
    if (open) {
      setAddress(initialAddress ?? "");
    } else {
      setAddress("");
    }
  }, [open, initialAddress]);

  const trimmedAddress = address.trim();
  const validAddress = useMemo(() => {
    return isAddress(trimmedAddress);
  }, [trimmedAddress]);

  return (
    <BaseDialog open={open} onClose={() => onClose(undefined)}>
      <Box className="flex justify-between items-center px-6 py-4 mb-4 border-b border-b-[#404040]">
        <Box className="flex-1" />
        <Typography variant="h5" className="font-semibold text-white">
          {initialAddress ? "Resume Offline Signer" : "Use Offline Signer"}
        </Typography>
        <Box className="flex flex-1 justify-end">
          <IconButton
            className="text-secondaryText"
            onClick={() => onClose(undefined)}
          >
            <Close />
          </IconButton>
        </Box>
      </Box>

      <Box className="flex flex-col p-4">
        <Box className="flex flex-col gap-2 mb-4">
          {initialAddress ? (
            <Typography>
              This console previously used this address for offline signing.
              Confirm below to continue, or enter a different address.
            </Typography>
          ) : (
            <>
              <Typography>
                Specify an address for offline signing. Balances and validators
                are loaded live from your node, and any transaction will be
                prepared unsigned for you to sign externally.
              </Typography>
              <Typography>
                It will be your responsibility to sign the transaction in a
                secure manner and then submit.
              </Typography>
            </>
          )}
        </Box>

        {!!wallets?.length && (
          <TextField
            select
            size="small"
            label="Saved wallets"
            sx={{
              bgcolor: "background.paper",
              "& .MuiSelect-icon": { color: "text.secondary" },
            }}
            className="mb-4"
            value={
              wallets.find(
                (w) => w.address.toLowerCase() === address.toLowerCase(),
              )?.address ?? ""
            }
            onChange={(event) => setAddress(event.target.value)}
          >
            {wallets.map((w) => (
              <MenuItem key={w.address} value={w.address}>
                {walletName(w)}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Input
          placeholder="Offline Signer Address"
          value={address}
          setValue={setAddress}
        />

        <Box className="flex flex-row items-center justify-end mt-4 gap-4">
          <Box>
            <Button
              color="secondary"
              variant="outlined"
              onClick={() => onClose(undefined)}
            >
              Cancel
            </Button>
          </Box>
          <Box>
            <Button
              color="primary"
              variant="contained"
              disabled={!validAddress}
              onClick={() => onClose(trimmedAddress as `0x${string}`)}
            >
              {initialAddress ? "Continue" : "Submit"}
            </Button>
          </Box>
        </Box>
      </Box>
    </BaseDialog>
  );
};
