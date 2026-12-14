// Endpoint registry + gateway discovery.
//
// tokens.bd publishes its canonical base URLs at
//   GET https://tokens.bd/api/gateway/config
//   -> { openaiBaseUrl: "https://api.tokens.bd/v1", anthropicBaseUrl: "https://api.tokens.bd" }
// We discover them at runtime and fall back to those documented constants.
// The website host (tokens.bd) also serves /api/models (public price feed,
// used only to fill pricing gaps) — never for model eligibility.

export const WEBSITE_URL = "https://tokens.bd";
export const GATEWAY_CONFIG_URL = `${WEBSITE_URL}/api/gateway/config`;
export const CATALOG_URL = `${WEBSITE_URL}/api/models`;
export const DEFAULT_OPENAI_BASE_URL = "https://api.tokens.bd/v1";
export const DEFAULT_ANTHROPIC_BASE_URL = "https://api.tokens.bd";

export const PROVIDER_ID = "tokens.bd";
export const PROVIDER_ID_RESPONSES = "tokens.bd-responses";
export const PROVIDER_ID_MESSAGES = "tokens.bd-messages";
export const ALL_PROVIDER_IDS = [PROVIDER_ID, PROVIDER_ID_RESPONSES, PROVIDER_ID_MESSAGES] as const;

export interface GatewayBases {
  openaiBaseUrl: string;
  anthropicBaseUrl: string;
}

export const DEFAULT_BASES: GatewayBases = {
  openaiBaseUrl: DEFAULT_OPENAI_BASE_URL,
  anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
};

export function timeoutSignal(ms: number): AbortSignal | undefined {
  try {
    const t = (AbortSignal as any).timeout;
    return typeof t === "function" ? t.call(AbortSignal, ms) : undefined;
  } catch {
    return undefined;
  }
}

function normalizeBase(u: unknown): string | undefined {
  if (typeof u !== "string") return undefined;
  const s = u.trim().replace(/\/+$/, "");
  return s.startsWith("https://") ? s : undefined;
}

let basesCache: { bases: GatewayBases; at: number } | null = null;
let basesInflight: Promise<GatewayBases> | null = null;
const BASES_TTL_MS = 5 * 60_000;

/** Discovered bases, cached 5 min, deduped; documented defaults on any failure. */
export async function getGatewayBases(force = false): Promise<GatewayBases> {
  if (!force && basesCache && Date.now() - basesCache.at < BASES_TTL_MS) return basesCache.bases;
  if (basesInflight) return basesInflight;
  basesInflight = (async (): Promise<GatewayBases> => {
    try {
      const res = await fetch(GATEWAY_CONFIG_URL, { signal: timeoutSignal(5_000) });
      if (!res.ok) throw new Error(`gateway config HTTP ${res.status}`);
      const data: any = await res.json();
      const bases: GatewayBases = {
        openaiBaseUrl: normalizeBase(data?.openaiBaseUrl) ?? DEFAULT_OPENAI_BASE_URL,
        anthropicBaseUrl: normalizeBase(data?.anthropicBaseUrl) ?? DEFAULT_ANTHROPIC_BASE_URL,
      };
      basesCache = { bases, at: Date.now() };
      return bases;
    } catch {
      return basesCache?.bases ?? DEFAULT_BASES;
    } finally {
      basesInflight = null;
    }
  })();
  return basesInflight;
}

/** Swap api.tokens.bd <-> tokens.bd for one retry on network failure. */
export function altHostUrl(url: string): string {
  if (url.startsWith("https://api.tokens.bd/")) return url.replace("https://api.tokens.bd/", "https://tokens.bd/");
  if (url.startsWith("https://tokens.bd/")) return url.replace("https://tokens.bd/", "https://api.tokens.bd/");
  return url;
}

// --- Legacy constants (removed in the cleanup commit; interim compat) ---
export const BASE_URL = DEFAULT_OPENAI_BASE_URL;
export const MESSAGES_BASE_URL = DEFAULT_ANTHROPIC_BASE_URL;
export const MODELS_URL = `${DEFAULT_OPENAI_BASE_URL}/models`;
export const USAGE_URL = `${DEFAULT_OPENAI_BASE_URL}/tokens/usage`;
export const COUNT_TOKENS_URL = `${DEFAULT_ANTHROPIC_BASE_URL}/v1/messages/count_tokens`;

export const ALL_ROLES = ["fast", "coder", "reasoner", "long-context", "private", "research"] as const;
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export const ROLE_THINKING_LEVELS: Record<string, readonly ThinkingLevel[]> = {
  fast: ["low", "medium"],
  coder: ["low", "medium", "high", "xhigh"],
  reasoner: ["high", "xhigh", "max"],
  "long-context": ["medium", "high", "xhigh"],
  private: ["low", "medium"],
  research: ["medium", "high", "max"],
};
