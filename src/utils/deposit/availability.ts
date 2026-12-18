import { getApiBaseURL } from "@/config/networks";
import { sessionFetch } from "@/session";
import { type DepositData } from "@/types";
import { parseValidatorsResponse } from "@/types/validator";
import { apiError } from "@/utils/apiError";
import { isValidPubkey } from "@/utils/hex";

// An empty 404 is deposit-backend's explicit response for an unknown validator.
// Never treat a generic proxy error or cached response as proof of absence.
export async function verifyNewValidators(
  deposits: DepositData[],
  chainId: number,
  signal?: AbortSignal,
) {
  const keys = deposits.map(({ pubkey }) => "0x" + pubkey.toLowerCase());
  if (
    !keys.length ||
    keys.some((k) => !isValidPubkey(k)) ||
    new Set(keys).size !== keys.length
  ) {
    throw new Error("Expected unique validator public keys.");
  }
  const selected = new Set(keys);
  const addresses = new Set(
    deposits
      .filter(({ withdrawal_credentials }) =>
        /^(01|02)/.test(withdrawal_credentials),
      )
      .map(
        ({ withdrawal_credentials }) =>
          "0x" + withdrawal_credentials.slice(-40).toLowerCase(),
      ),
  );
  const options = { cache: "no-store", redirect: "error", signal } as const;
  const base = getApiBaseURL(chainId) + "/v1";

  // Pending deposits may only appear in the withdrawal address index. The
  // connected account may be a different address from every withdrawal address.
  for (const address of addresses) {
    const response = await sessionFetch(
      `${base}/validators/${address}?fresh=1`,
      options,
    );
    if (response.status !== 200 && response.status !== 404)
      throw await apiError(response);
    if (response.headers.get("X-Cache") !== "BYPASS")
      throw new Error("Unable to refresh pending deposits.");
    if (response.status === 404) {
      if ((await response.clone().text()) === "") continue;
      throw await apiError(response);
    }
    for (const { validator, pending_deposits } of parseValidatorsResponse(
      await response.json(),
    )) {
      if (
        selected.has(validator.validator.pubkey.toLowerCase()) ||
        pending_deposits.some(({ pubkey }) =>
          selected.has(pubkey.toLowerCase()),
        )
      ) {
        throw new Error(
          "A selected validator already exists or has a pending deposit.",
        );
      }
    }
  }

  for (let i = 0; i < keys.length; i += 4) {
    await Promise.all(
      keys.slice(i, i + 4).map(async (key) => {
        const response = await sessionFetch(
          `${base}/validator/${key}?fresh=1`,
          options,
        );
        if (response.status === 200) {
          throw new Error(
            `Validator ${key} already exists. Use Top-Up to add funds.`,
          );
        }
        if (response.status !== 404 || (await response.clone().text()) !== "")
          throw await apiError(response);
        if (response.headers.get("X-Cache") !== "BYPASS") {
          throw new Error(
            `Unable to verify validator ${key}. Check the beacon backend before depositing.`,
          );
        }
      }),
    );
  }
}
