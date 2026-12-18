import Tooltip from "@mui/material/Tooltip";
import clsx from "clsx";
import type { ComponentProps } from "react";

export const POCKETS_URL = "https://github.com/runpockets/pockets";
export const POCKETS_EDITION_REPO_URL =
  "https://github.com/thetoasteth/staker-console";

type PocketsIconProps = ComponentProps<"svg">;

export const PocketsIcon = ({ className, ...props }: PocketsIconProps) => {
  return (
    <svg
      viewBox="0 0 500 500"
      fill="none"
      aria-hidden="true"
      className={clsx("shrink-0", className)}
      {...props}
    >
      <path
        d="M0 0 H500 V228 H92 V500 H0 V136 H408 V92 H0 Z"
        className="fill-[#ECECEC]"
      />
      <rect
        x="136"
        y="272"
        width="364"
        height="92"
        className="fill-[#6BCB8B]"
      />
      <rect
        x="136"
        y="408"
        width="364"
        height="92"
        className="fill-[#7A7A76]"
      />
    </svg>
  );
};

interface PocketsEditionBadgeProps {
  size?: "xs" | "sm" | "md";
  className?: string;
}

export const PocketsEditionBadge = ({
  size = "md",
  className,
}: PocketsEditionBadgeProps) => {
  return (
    <Tooltip title="Pockets Edition of Staker Console">
      <a
        href={POCKETS_EDITION_REPO_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Pockets Edition"
        className={clsx(
          "inline-flex items-center rounded-sm no-underline transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6BCB8B]/60",
          size === "xs"
            ? "gap-1.5 text-xs leading-none"
            : size === "sm"
              ? "gap-1.5 text-xs leading-none"
              : "gap-2 text-xs leading-none",
          className,
        )}
      >
        <span
          className={clsx(
            "inline-flex shrink-0 items-center justify-center rounded-[5px] bg-[#111111] ring-1 ring-white/12",
            size === "xs"
              ? "size-5 p-1"
              : size === "sm"
                ? "size-5.5 p-1"
                : "size-6 p-1",
          )}
        >
          <PocketsIcon className="size-full" />
        </span>
        <span className="inline-flex items-baseline gap-1">
          <span className="font-mono font-semibold tracking-[-0.02em] text-white">
            Pockets
          </span>
          <span className="font-medium text-[#6BCB8B]">Edition</span>
        </span>
      </a>
    </Tooltip>
  );
};
