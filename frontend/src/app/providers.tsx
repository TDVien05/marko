import { useState, type ReactNode } from "react"
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ApiError, setUnauthorizedHandler } from "@/lib/api"
import { meKey } from "@/features/auth/api"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const qc = new QueryClient({
      queryCache: new QueryCache(),
      defaultOptions: {
        queries: {
          staleTime: 15_000,
          refetchOnWindowFocus: true,
          retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
        },
      },
    })
    // Mọi 401 (trừ /auth/me) coi như hết phiên: RequireAuth sẽ chuyển sang /login?next=...
    setUnauthorizedHandler(() => qc.setQueryData(meKey, null))
    return qc
  })
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
      <Toaster position="bottom-right" />
    </QueryClientProvider>
  )
}
