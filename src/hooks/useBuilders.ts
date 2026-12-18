import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useConnection, useChainId } from "wagmi";

import { getApiBaseURL } from "@/config/networks";
import { sessionFetch } from "@/session";
import {
  Builder,
  BuildersData,
  BuildersResponse,
  BuilderStatus,
  convertBuilderResponse,
  parseBuildersResponse,
} from "@/types/builder";
import { apiError } from "@/utils/apiError";

export const fetchBuilders = async (
  address: string | undefined,
  chainId: number,
): Promise<BuildersResponse[]> => {
  const baseUrl = getApiBaseURL(chainId);
  const endpoint = `/v1/builders/${address}`;
  const url = `${baseUrl}${endpoint}`;

  const response = await sessionFetch(url.toString());

  // The backend returns an empty 404 for addresses with no builders. Only
  // accept an uncached response passed through by our allowlisted proxy.
  if (
    response.status === 404 &&
    response.headers.get("X-Cache") === "BYPASS" &&
    (await response.clone().text()) === ""
  )
    return [];
  if (response.status === 200) {
    return parseBuildersResponse(await response.json());
  } else {
    throw await apiError(response);
  }
};

export const useBuilders = () => {
  const { address } = useConnection();
  const chainId = useChainId();

  const currentAddress = address ? (address as string) : undefined;

  const response = useQuery<BuildersResponse[], Error>({
    queryKey: ["builders", currentAddress, chainId],
    queryFn: () => fetchBuilders(currentAddress, chainId),
    enabled: !!currentAddress && !!chainId,
    retry: false,
    refetchInterval: 24 * 1000,
  });

  const builderData: BuildersData = useMemo(() => {
    const rawData = response.data ?? [];

    const builders = rawData
      .map((item) =>
        convertBuilderResponse(
          item.builder,
          item.pending_payments,
          item.pending_withdrawals,
        ),
      )
      .filter(
        (b: Builder) =>
          !!currentAddress &&
          b.executionAddress.toLowerCase() === currentAddress.toLowerCase(),
      );

    return {
      activeBuilderCount: builders.filter(
        (b) => b.status === BuilderStatus.active,
      ).length,
      builders,
      builderCount: builders.length,
      totalBalance: builders.reduce((total, b) => total + b.balance, 0),
      totalPendingChange: builders.reduce(
        (total, b) =>
          total + b.pendingPaymentChange + b.pendingWithdrawalChange,
        0,
      ),
    };
  }, [response.data, currentAddress]);

  return {
    ...response,
    data: builderData,
  };
};
