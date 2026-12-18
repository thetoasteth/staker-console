import { useQuery } from "@tanstack/react-query";
import { useChainId } from "wagmi";

import { getApiBaseURL, getSlotsPerEpoch } from "@/config/networks";
import { sessionFetch } from "@/session";
import { HeadResponse } from "@/types";
import { apiError } from "@/utils/apiError";

const fetchHead = async (apiBaseUrl: string): Promise<HeadResponse> => {
  const response = await sessionFetch(`${apiBaseUrl}/v1/head`);
  if (!response.ok) {
    throw await apiError(response);
  }
  return response.json();
};

export const useCurrentEpoch = (): number | undefined => {
  const chainId = useChainId();
  const apiBaseUrl = getApiBaseURL(chainId);
  const slotsPerEpoch = getSlotsPerEpoch(chainId);

  const { data } = useQuery<HeadResponse, Error>({
    queryKey: ["head", chainId],
    queryFn: () => fetchHead(apiBaseUrl),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  if (!data) {
    return undefined;
  }

  const slot = Number(data.slot);
  return Number.isFinite(slot) ? Math.floor(slot / slotsPerEpoch) : undefined;
};
