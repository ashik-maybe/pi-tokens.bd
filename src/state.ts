// Shared extension state (single Pi instance per process; not persisted).
//
// lastRequestId     — x-tokens-request-id of the last tokens.bd response
// lastHeaderSnapshot— window/credits/wallet headers of the last response,
//                     rendered in the footer status segment
// diagnostics       — last catalog fetch outcome (for /tokens status)
// modelPricing      — id -> USD/1M prices from the last catalog fetch

export interface HeaderSnapshot {
  at: string;
  windowType?: string;
  windowUnit?: string;
  windowLimit?: number;
  windowRemaining?: number;
  windowReset?: string;
  creditsRemaining?: number;
  walletRemaining?: number;
  paidBy?: string;
  freeRemaining?: number;
  freeLimit?: number;
  deprecation?: string;
  successor?: string;
}

export interface CatalogDiagnostic {
  at: string;
  host: string;
  count: number;
  pricedCount: number;
  source: "live" | "stored" | "empty";
  enrichmentUsed: boolean;
}

export const extensionState = {
  lastRequestId: null as string | null,
  lastRetryAfterSeconds: null as number | null,
  lastHeaderSnapshot: null as HeaderSnapshot | null,
  diagnostics: null as CatalogDiagnostic | null,
  modelPricing: {} as Record<string, { input: number; output: number }>,
  // Legacy fields (removed in cleanup commit; interim compat for old modules)
  lastUsage: null as any,
  routerPlan: null as "weekly" | "monthly" | null,
  routerMode: null as "auto" | "economy" | "hard" | null,
  modelUsage: {} as Record<string, number>,
};
