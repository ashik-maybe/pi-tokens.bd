// Shared extension state (single Pi instance per process; not persisted).
//
// lastRequestId     — x-tokens-request-id of the last tokens.bd response
// lastHeaderSnapshot— window/credits/wallet headers of the last response,
//                     shown by /tokensbd status (no persistent footer UI)
// diagnostics       — last catalog fetch outcome (for /tokensbd status)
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
  walletReason?: string;
  attempts?: number;
  rateLimitLimit?: number;
  rateLimitRemaining?: number;
  rateLimitReset?: string;
  modelAlias?: string;
  resolvedModel?: string;
  freeRemaining?: number;
  freeLimit?: number;
  deprecation?: string;
  successor?: string;
}

export interface ModelDetail {
  pricing: { input: number; output: number; cacheRead?: number; cacheWrite?: number } | null;
  pricingBdt: { input: number; output: number } | null;
  capabilities: Record<string, boolean | null>;
  inputModalities: string[];
  freeRequests: { limit?: number; remaining?: number; period?: string; resetsAt?: string; afterLimit?: string } | null;
  retiresAt: string | null;
  successor: string | null;
  reasoning: boolean;
  reasoningEfforts: string[] | null;
  contextWindow: number;
  maxTokens: number;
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
  modelDetails: {} as Record<string, ModelDetail>,
  lastError: null as { code: string; at: string } | null,
};
