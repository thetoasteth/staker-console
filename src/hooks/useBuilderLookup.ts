import { useQueries } from "@tanstack/react-query";
import { useChainId } from "wagmi";

import { getApiBaseURL } from "@/config/networks";
import { sessionFetch } from "@/session";
import { BuilderResponse, parseBuilderResponse } from "@/types/builder";
import { apiError } from "@/utils/apiError";

export const fetchBuilder = async (
  pubkey: string,
  chainId: number,
): Promise<BuilderResponse | null> => {
  const response = await sessionFetch(
    `${getApiBaseURL(chainId)}/v1/builder/${pubkey}?fresh=1`,
    { cache: "no-store", redirect: "error" },
  );

  if (
    response.status === 404 &&
    response.headers.get("X-Cache") === "BYPASS" &&
    (await response.clone().text()) === ""
  ) {
    return null;
  } else if (response.status === 200) {
    const result = parseBuilderResponse(await response.json());
    if (result.builder.pubkey.toLowerCase() !== pubkey.toLowerCase())
      throw new Error("Builder key mismatch");
    return result;
  } else {
    throw await apiError(response);
  }
};

export const useBuilderLookup = (pubkeys: `0x${string}`[]) => {
  const chainId = useChainId();

  const results = useQueries({
    queries: pubkeys.map((pubkey) => ({
      queryKey: ["builder", pubkey.toLowerCase(), chainId],
      queryFn: () => fetchBuilder(pubkey, chainId),
      retry: false,
    })),
  });

  return {
    builders: results.map((result) => result.data),
    errors: results.map((result) => result.error),
    isLoading: results.some((result) => result.isLoading),
  };
};
