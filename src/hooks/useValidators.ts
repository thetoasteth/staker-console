import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useConnection, useChainId } from "wagmi";

import { getApiBaseURL } from "@/config/networks";
import { sessionFetch } from "@/session";
import {
  Credentials,
  ValidatorsData,
  convertValidatorResponse,
  parseValidatorsResponse,
  Validator,
  ValidatorsResponse,
  ValidatorStatus,
} from "@/types/validator";
import { apiError } from "@/utils/apiError";

export async function fetchValidators(address: string, chainId: number) {
  const response = await sessionFetch(
    `${getApiBaseURL(chainId)}/v1/validators/${address}`,
  );
  if (response.status === 404 && (await response.clone().text()) === "")
    return [];
  if (response.status !== 200) throw await apiError(response);
  return parseValidatorsResponse(await response.json());
}

function validatorQuery(address: string, chainId: number) {
  return {
    queryKey: ["validators", address.toLowerCase(), chainId],
    queryFn: () => fetchValidators(address, chainId),
    enabled: !!address && !!chainId,
    retry: false,
    refetchInterval: 24 * 1000,
  };
}

export function summarizeValidators(
  groups: { address: string; rows: ValidatorsResponse[] }[],
): ValidatorsData {
  const byKey = new Map<string, Validator>();
  for (const { address, rows } of groups) {
    for (const item of rows) {
      const validator = convertValidatorResponse(
        item.validator,
        item.pending_deposits,
        item.pending_partial_withdrawals,
      );
      if (
        !validator ||
        (validator.credentials !== Credentials.bls &&
          validator.withdrawalAddress.toLowerCase() !== address.toLowerCase())
      )
        continue;
      byKey.set(validator.pubkey.toLowerCase(), validator);
    }
  }
  const validators = Array.from(byKey.values());
  const activeValidatorCount = validators.filter((v) =>
    [
      ValidatorStatus.active_ongoing,
      ValidatorStatus.active_exiting,
      ValidatorStatus.active_slashed,
    ].includes(v.status),
  ).length;
  const validatorCount = validators.length;
  const totalBalance = validators.reduce(
    (count, validator) => count + validator.totalBalance,
    0,
  );
  const totalDepositAmount = validators.reduce(
    (count, validator) => count + validator.pendingDepositChange,
    0,
  );
  const totalEffective = validators.reduce(
    (count, validator) => count + validator.effectiveBalance,
    0,
  );
  const totalWithdrawalAmount = validators.reduce(
    (count, validator) => count + validator.pendingWithdrawalChange,
    0,
  );

  return {
    activeValidatorCount,
    validators,
    validatorCount,
    totalBalance,
    totalDepositAmount,
    totalEffective,
    totalWithdrawalAmount,
  };
}

// Transaction screens only read the connected account. The dashboard owns the
// separate multi-query view and never writes aggregated data into this cache.
export const useValidators = () => {
  const { address = "" } = useConnection();
  const chainId = useChainId();
  const response = useQuery(validatorQuery(address, chainId));
  const data = useMemo(
    () => summarizeValidators([{ address, rows: response.data ?? [] }]),
    [response.data, address],
  );
  return { ...response, data };
};

export function useDashboardValidators(addresses: string[]) {
  const chainId = useChainId();
  return useQueries({
    queries: addresses.map((address) => validatorQuery(address, chainId)),
    combine: (results) => {
      const ready = results.flatMap((result, i) =>
        result.isSuccess ? [{ address: addresses[i], rows: result.data }] : [],
      );
      return {
        data: summarizeValidators(ready),
        pending: results.some((result) => result.isPending),
        ready: ready.length,
        errors: results.flatMap((result, i) =>
          result.error
            ? [{ address: addresses[i], message: result.error.message }]
            : [],
        ),
      };
    },
  });
}
