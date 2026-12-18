import { Warning } from "@mui/icons-material";
import { Alert, CircularProgress } from "@mui/material";
import { ReactNode } from "react";

import { NoValidators } from "@/components/NoValidators";
import { useValidators } from "@/hooks/useValidators";

interface ValidatorsWrapperParams {
  children?: ReactNode;
}

/**
 * Wrapper for tables that make use of useValidators.
 * Will handle loading, error, and an empty data set.
 */
export const ValidatorsWrapper = ({ children }: ValidatorsWrapperParams) => {
  const { data: validatorData, isLoading, isError, error } = useValidators();

  return isError ? (
    <Alert
      className="my-6 rounded-xl bg-error/50 text-white"
      severity="error"
      variant="filled"
      icon={<Warning />}
    >
      {error?.message}
    </Alert>
  ) : isLoading ? (
    <div className="mt-4 flex justify-center">
      <CircularProgress />
    </div>
  ) : validatorData?.validatorCount === 0 ? (
    <NoValidators />
  ) : (
    children
  );
};
