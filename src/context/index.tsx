import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode } from "react";
import { WagmiProvider } from "wagmi";

import { config } from "@/config/wagmi";

import { SelectedValidatorProvider } from "./SelectedValidatorContext";

const queryClient = new QueryClient();

function ContextProvider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={config} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>
        <SelectedValidatorProvider>{children}</SelectedValidatorProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

export default ContextProvider;
