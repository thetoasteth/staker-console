import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useChainId } from "wagmi";

import { getApiBaseURL } from "@/config/networks";
import { sessionFetch } from "@/session";
import {
  Validator,
  ValidatorResponse,
  convertValidatorResponse,
  parseValidatorResponse,
} from "@/types/validator";
import { apiError } from "@/utils/apiError";

const apiFetch = async (
  pubkey: string,
  chainId: number,
): Promise<ValidatorResponse | null> => {
  const baseUrl = getApiBaseURL(chainId);
  const endpoint = `/v1/validator/${pubkey}`;
  const url = `${baseUrl}${endpoint}`;

  const response = await sessionFetch(url.toString());

  if (response.status === 404 && (await response.clone().text()) === "") {
    return null;
  } else if (response.status === 200) {
    const validator = parseValidatorResponse(await response.json());
    if (validator?.validator.pubkey.toLowerCase() !== pubkey.toLowerCase())
      throw new Error("Validator key mismatch");
    return validator;
  } else {
    throw await apiError(response);
  }
};

export const validatorQueryOptions = (pubkey: string, chainId: number) =>
  queryOptions<ValidatorResponse | null, Error, Validator | undefined>({
    queryKey: [pubkey, chainId],
    queryFn: () => apiFetch(pubkey, chainId),
    enabled: !!pubkey && !!chainId,
    gcTime: 5 * 60 * 1000,
    staleTime: 5 * 60 * 1000,
    select: convertValidatorResponse,
  });

export const useValidator = (pubkey: string) => {
  const chainId = useChainId();
  const queryClient = useQueryClient();

  const query = useQuery(validatorQueryOptions(pubkey, chainId));

  const clearData = () => {
    queryClient.removeQueries({ queryKey: [pubkey, chainId] });
  };

  return { ...query, clearData };
};
