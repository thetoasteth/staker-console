import InfoOutlined from "@mui/icons-material/InfoOutlined";
import Tooltip from "@mui/material/Tooltip";
import clsx from "clsx";

import { OFFLINE_SIGNER_TOOLTIP } from "@/utils/offlineState";

type Props = {
  className?: string;
  menuOpen?: boolean;
};

export function OfflineSignerBadge({ className, menuOpen }: Props) {
  const icon = <InfoOutlined sx={{ fontSize: 13 }} />;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded bg-[#333333] px-1.5 py-0.5 text-xs text-secondaryText",
        className,
      )}
    >
      Offline signer
      {menuOpen ? (
        icon
      ) : (
        <Tooltip
          arrow
          describeChild
          disableInteractive
          disableTouchListener
          title={OFFLINE_SIGNER_TOOLTIP}
          slotProps={{ transition: { timeout: { enter: 150, exit: 0 } } }}
        >
          <span className="inline-flex cursor-help">{icon}</span>
        </Tooltip>
      )}
    </span>
  );
}
