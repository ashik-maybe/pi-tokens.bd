// Catalog fetch + model mapping. The documented, key-filtered
// GET /v1/models is the sole source of model eligibility; the public
// website feed (/api/models) only fills pricing/capability gaps and
// never adds models. Both are fetched free (not metered, not billed).
//
// Normalization is deliberately shape-tolerant: documented fields
// (context_length, pricing{input,...}, input_modalities,
// reasoning_efforts) and website-feed fields (contextWindow,
// pricing.*PricePerMillionUsd, prices.cacheReadPerMillionUsd,
// inputModalities) are all accepted and merged per-field.
//
// Unknown pricing is reported as unknown (hasPricing=false), never
// confused with a genuinely free $0 model.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { RefreshModelsContext } from "@earendil-works/pi-ai/compat";
import {
  anthropicMessagesApi,
  openAICompletionsApi,
  openAIResponsesApi,
} from "@earendil-works/pi-ai/compat";
import {
  CATALOG_URL,
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_OPENAI_BASE_URL,
  PROVIDER_ID,
  PROVIDER_ID_MESSAGES,
  PROVIDER_ID_RESPONSES,
  ALL_ROLES,
  altHostUrl,
  getGatewayBases,
  type GatewayBases,
} from "./config.js";
import {
  agentDir,
  readJson,
  num,
  extractApiKey,
  timeoutSignal,
} from "./utils.js";
import { extensionState } from "./state.js";

export interface NormalizedPricing {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface NormalizedModel {
  id: string;
  name: string;
  contextWindow: number;
  maxTokens: number;
  pricing: NormalizedPricing | null;
  reasoning: boolean;
  reasoningEfforts: string[] | null;
  inputModalities: string[];
  capabilities: Record<string, boolean | null>;
  freeRequests: { limit?: number; remaining?: number; period?: string; resetsAt?: string } | null;
  retiresAt: string | null;
  successor: string | null;
}

interface EnrichmentEntry {
  contextWindow?: number;
  pricingSources: any[];
  inputModalities: string[];
  capabilities: Record<string, boolean | null>;
}

type EnrichmentMap = Map<string, EnrichmentEntry>;

const PI_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

function normKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function priceFrom(objects: any[], targets: readonly string[]): number | undefined {
  const wanted = new Set(targets.map(normKey));
  for (const obj of objects) {
    if (!obj || typeof obj !== "object") continue;
    for (const [k, v] of Object.entries(obj)) {
      if (!wanted.has(normKey(k))) continue;
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

const PRICE_KEYS = {
  input: ["input", "inputPricePerMillionUsd", "inputPerMillionUsd", "inputUsdPerMillion", "inputPriceUsdPerMillion"],
  output: ["output", "outputPricePerMillionUsd", "outputPerMillionUsd", "outputUsdPerMillion", "outputPriceUsdPerMillion"],
  cacheRead: ["cacheRead", "cacheReadPricePerMillionUsd", "cacheReadPerMillionUsd", "cacheReadInputUsdPerMillion", "cachedInput", "cacheReadUsdPerMillion"],
  cacheWrite: ["cacheWrite", "cacheWritePricePerMillionUsd", "cacheWritePerMillionUsd", "cacheWriteInputUsdPerMillion", "cacheCreation", "cacheWriteUsdPerMillion"],
} as const;

function extractPricing(objects: any[]): NormalizedPricing | null {
  const input = priceFrom(objects, PRICE_KEYS.input);
  const output = priceFrom(objects, PRICE_KEYS.output);
  if (input === undefined || output === undefined) return null;
  return {
    input,
    output,
    cacheRead: priceFrom(objects, PRICE_KEYS.cacheRead),
    cacheWrite: priceFrom(objects, PRICE_KEYS.cacheWrite),
  };
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function asCapabilities(v: unknown): Record<string, boolean | null> {
  if (!v || typeof v !== "object") return {};
  const out: Record<string, boolean | null> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = typeof val === "boolean" ? val : null;
  }
  return out;
}

export function normalizeModel(raw: any, enr?: EnrichmentEntry, costOverride?: CostEntry): NormalizedModel {
  const id = String(raw?.id ?? raw?.alias ?? "").trim();
  const effortsRaw = raw?.reasoning_efforts ?? raw?.reasoningEfforts;
  const reasoningEfforts = Array.isArray(effortsRaw) && effortsRaw.length
    ? effortsRaw.filter((x): x is string => typeof x === "string")
    : null;
  const caps: Record<string, boolean | null> = { ...(enr?.capabilities ?? {}), ...asCapabilities(raw?.capabilities) };
  const reasoningRaw = raw?.reasoning ?? raw?.supports_reasoning ?? raw?.supportsReasoning ?? caps.reasoning;
  const modalitiesRaw = raw?.input_modalities ?? raw?.inputModalities ?? raw?.input ?? enr?.inputModalities ?? [];
  const pricing =
    extractPricing([raw?.pricing, raw?.prices, ...(enr?.pricingSources ?? [])]) ??
    (costOverride && Number.isFinite(costOverride.input) && Number.isFinite(costOverride.output)
      ? { input: costOverride.input, output: costOverride.output, cacheRead: costOverride.cacheRead, cacheWrite: costOverride.cacheWrite }
      : null);
  const fr = raw?.free_requests ?? raw?.freeRequests;
  return {
    id,
    name: String(raw?.name ?? raw?.displayName ?? id),
    contextWindow: num(raw?.context_length ?? raw?.contextWindow ?? enr?.contextWindow, 128000),
    maxTokens: num(raw?.max_output_tokens ?? raw?.maxTokens ?? raw?.max_tokens, 8192),
    pricing,
    reasoning: reasoningEfforts ? true : Boolean(reasoningRaw),
    reasoningEfforts,
    inputModalities: asStringArray(modalitiesRaw),
    capabilities: caps,
    freeRequests: fr && typeof fr === "object"
      ? {
          limit: num(fr.limit, NaN),
          remaining: num(fr.remaining, NaN),
          period: typeof fr.period === "string" ? fr.period : undefined,
          resetsAt: typeof fr.resets_at === "string" ? fr.resets_at : typeof fr.resetsAt === "string" ? fr.resetsAt : undefined,
        }
      : null,
    retiresAt: typeof (raw?.retires_at ?? raw?.retiresAt) === "string" ? String(raw?.retires_at ?? raw?.retiresAt) : null,
    successor: typeof (raw?.successor) === "string" ? raw.successor : null,
  };
}

export function thinkingLevelMapFor(n: NormalizedModel): Record<string, string | null> | undefined {
  if (!n.reasoningEfforts?.length) return undefined;
  const map: Record<string, string | null> = {};
  for (const lvl of PI_THINKING_LEVELS) map[lvl] = n.reasoningEfforts.includes(lvl) ? lvl : null;
  return map;
}

export function toPiModel(n: NormalizedModel, provider: string, baseUrl: string): Record<string, any> {
  const inputPrice = n.pricing?.input ?? 0;
  const modalities: string[] = ["text"];
  if (n.inputModalities.includes("image") || n.capabilities.image === true) modalities.push("image");
  const model: Record<string, any> = {
    type: "chat",
    id: n.id,
    name: n.name,
    api: provider === PROVIDER_ID_MESSAGES ? "anthropic-messages" : provider === PROVIDER_ID_RESPONSES ? "openai-responses" : "openai-completions",
    provider,
    baseUrl,
    reasoning: n.reasoning,
    input: modalities,
    // Gateway bills unknown cache buckets at the input price (pricing docs).
    cost: {
      input: inputPrice,
      output: n.pricing?.output ?? 0,
      cacheRead: n.pricing?.cacheRead ?? inputPrice,
      cacheWrite: n.pricing?.cacheWrite ?? inputPrice,
    },
    contextWindow: n.contextWindow,
    maxTokens: n.maxTokens,
  };
  const tlm = thinkingLevelMapFor(n);
  if (tlm) model.thinkingLevelMap = tlm;
  const labels: string[] = [];
  if (n.freeRequests && Number.isFinite(n.freeRequests.remaining) && Number.isFinite(n.freeRequests.limit)) {
    labels.push(`free ${n.freeRequests.remaining}/${n.freeRequests.limit}`);
  } else if (n.pricing && n.pricing.input === 0 && n.pricing.output === 0) {
    labels.push("free");
  }
  if (n.retiresAt) labels.push(`retires ${n.retiresAt.slice(0, 10)}`);
  if (n.capabilities.tools === false) labels.push("no tools");
  if (labels.length) model.label = labels.join(" · ");
  if (n.retiresAt) model.rank = 1;
  return model;
}

// --- Live fetches (deduped across the three provider variants) ---

interface CatalogResult {
  ok: boolean;
  host: string;
  data: any[];
  enrichment: EnrichmentMap;
  enrichmentUsed: boolean;
  bases: GatewayBases;
}

let lastNormalized: NormalizedModel[] = [];
let catalogCache: { fingerprint: string; at: number; result: CatalogResult } | null = null;
const CATALOG_TTL_MS = 60_000;

function fingerprint(apiKey: string): string {
  return `${apiKey.length}:${apiKey.slice(-6)}`;
}

async function fetchJson(url: string, apiKey: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean; status: number; data: any }> {
  const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  try {
    const res = await fetch(url, { headers, signal: signal ?? timeoutSignal(10_000) });
    const data = await res.json().catch(() => undefined);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: undefined };
  }
}

export function parseEnrichment(data: any): EnrichmentMap {
  const map: EnrichmentMap = new Map();
  for (const m of Array.isArray(data?.models) ? data.models : []) {
    const alias = String(m?.alias ?? "").trim();
    if (!alias || m?.isActive === false) continue;
    map.set(alias, {
      contextWindow: num(m?.contextWindow, NaN),
      pricingSources: [m?.pricing, m?.prices],
      inputModalities: asStringArray(m?.inputModalities),
      capabilities: asCapabilities(m?.capabilities),
    });
  }
  return map;
}

function needsEnrichment(data: any[]): boolean {
  return data.some((raw) => {
    const p = raw?.pricing ?? raw?.prices;
    return !p || !Number.isFinite(Number(p.input ?? p.inputPricePerMillionUsd ?? p.inputPerMillionUsd));
  });
}

async function fetchCatalog(apiKey: string, signal?: AbortSignal): Promise<CatalogResult> {
  const bases = await getGatewayBases();
  const fp = fingerprint(apiKey);
  if (catalogCache && catalogCache.fingerprint === fp && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.result;
  }
  const modelsUrl = `${bases.openaiBaseUrl}/models`;
  let res = await fetchJson(modelsUrl, apiKey, signal);
  let host = bases.openaiBaseUrl;
  if (!res.ok && res.status === 0) {
    const alt = altHostUrl(modelsUrl);
    if (alt !== modelsUrl) {
      const retry = await fetchJson(alt, apiKey, signal);
      if (retry.ok) { res = retry; host = alt.replace(/\/models$/, ""); }
    }
  }
  if (!res.ok) return { ok: false, host, data: [], enrichment: new Map(), enrichmentUsed: false, bases };
  const data: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
  let enrichment: EnrichmentMap = new Map();
  let enrichmentUsed = false;
  if (data.length && needsEnrichment(data)) {
    const enr = await fetchJson(CATALOG_URL, undefined, signal);
    if (enr.ok) { enrichment = parseEnrichment(enr.data); enrichmentUsed = enrichment.size > 0; }
  }
  const result: CatalogResult = { ok: true, host, data, enrichment, enrichmentUsed, bases };
  catalogCache = { fingerprint: fp, at: Date.now(), result };
  return result;
}

function storedFallback(context: RefreshModelsContext): any[] {
  if ((context as any).stored?.models?.length) return (context as any).stored.models as any[];
  return [];
}

export function providerApiAndBaseUrl(provider: string) {
  if (provider === PROVIDER_ID_MESSAGES) return { api: anthropicMessagesApi(), baseUrl: DEFAULT_ANTHROPIC_BASE_URL };
  if (provider === PROVIDER_ID_RESPONSES) return { api: openAIResponsesApi(), baseUrl: DEFAULT_OPENAI_BASE_URL };
  return { api: openAICompletionsApi(), baseUrl: DEFAULT_OPENAI_BASE_URL };
}

export async function fetchNativeModels(context: RefreshModelsContext, provider: string = PROVIDER_ID): Promise<any[]> {
  const apiKey = extractApiKey(context.credential) ?? process.env.TOKENS_API_KEY;
  if (!apiKey) {
    extensionState.diagnostics = { at: new Date().toISOString(), host: "", count: 0, pricedCount: 0, source: "stored", enrichmentUsed: false };
    return storedFallback(context);
  }
  const result = await fetchCatalog(apiKey, context.signal);
  if (!result.ok) {
    extensionState.diagnostics = { at: new Date().toISOString(), host: result.host, count: 0, pricedCount: 0, source: "stored", enrichmentUsed: result.enrichmentUsed };
    return storedFallback(context);
  }
  const normalized = result.data
    .map((raw) => normalizeModel(raw, result.enrichment.get(String(raw?.id ?? ""))))
    .filter((n) => n.id);
  lastNormalized = normalized;
  const priced = normalized.filter((n) => n.pricing);
  extensionState.modelPricing = Object.fromEntries(priced.map((n) => [n.id, { input: n.pricing!.input, output: n.pricing!.output }]));
  extensionState.diagnostics = {
    at: new Date().toISOString(),
    host: result.host,
    count: normalized.length,
    pricedCount: priced.length,
    source: normalized.length ? "live" : "empty",
    enrichmentUsed: result.enrichmentUsed,
  };
  const baseUrl = provider === PROVIDER_ID_MESSAGES ? result.bases.anthropicBaseUrl : result.bases.openaiBaseUrl;
  return normalized.map((n) => toPiModel(n, provider, baseUrl));
}

// --- Legacy exports (interim compat; removed in cleanup commit) ---

interface CostEntry { input: number; output: number; cacheRead: number; cacheWrite: number; contextWindow: number }
interface CatalogModel { alias: string; contextWindow: number; input: number; output: number; cacheRead?: number; cacheWrite?: number }
type LadderMap = Record<string, string[]>;

const ALWAYS_THINKING_HINTS = [/kimi-?k3/i, /glm-?5\.3/i];
export function isAlwaysThinking(alias: string, description?: unknown): boolean {
  if (description && /always.+(think|reason)/i.test(String(description))) return true;
  return ALWAYS_THINKING_HINTS.some((re) => re.test(alias));
}

export function getLastCatalog(): CatalogModel[] {
  return lastNormalized.map((n) => ({
    alias: n.id,
    contextWindow: n.contextWindow,
    input: n.pricing?.input ?? Number.NaN,
    output: n.pricing?.output ?? Number.NaN,
    cacheRead: n.pricing?.cacheRead,
    cacheWrite: n.pricing?.cacheWrite,
  }));
}

export function effectiveCosts(): Record<string, CostEntry> {
  const out: Record<string, CostEntry> = {};
  for (const n of lastNormalized) {
    if (!n.pricing) continue;
    out[n.id] = {
      input: n.pricing.input,
      output: n.pricing.output,
      cacheRead: n.pricing.cacheRead ?? n.pricing.input,
      cacheWrite: n.pricing.cacheWrite ?? n.pricing.input,
      contextWindow: n.contextWindow,
    };
  }
  return out;
}

export async function fetchModelsRaw(apiKey: string, signal?: AbortSignal): Promise<any[]> {
  void signal;
  const result = await fetchCatalog(apiKey);
  return result.ok ? result.data : [];
}

export function mapModels(models: any[], costs: Record<string, CostEntry>, provider: string, baseUrl: string) {
  return models
    .map((raw) => normalizeModel(raw, undefined, costs[String(raw?.id ?? "")]))
    .filter((n) => n.id)
    .map((n) => toPiModel(n, provider, baseUrl));
}

export function deriveLadder(catalog: CatalogModel[]): LadderMap {
  const priced = catalog.filter((m) => Number.isFinite(m.input) && Number.isFinite(m.output));
  const byCost = [...priced].sort((a, b) => a.input + a.output - (b.input + b.output));
  const ids = (list: CatalogModel[]) => list.slice(0, 4).map((m) => m.alias);
  const algorithm: LadderMap = {
    fast: ids(byCost.filter((m) => m.contextWindow <= 256000)),
    coder: ids(byCost.filter((m) => m.contextWindow >= 256000)),
    reasoner: ids([...byCost].sort((a, b) => b.contextWindow - a.contextWindow).filter((m) => m.contextWindow >= 1000000)),
    "long-context": ids([...byCost].sort((a, b) => b.contextWindow - a.contextWindow)),
    private: ids(byCost),
    research: ids(byCost),
  };
  const cheapest = ids(byCost);
  for (const role of Object.keys(algorithm)) {
    if (!algorithm[role].length && cheapest.length) algorithm[role] = cheapest;
  }
  const cleanList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean) : [];
  const envOverride: LadderMap = {};
  for (const role of ALL_ROLES) {
    const envKey = `TOKENS_${role.replaceAll("-", "_").toUpperCase()}`;
    const list = String(process.env[envKey] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (list.length) envOverride[role] = list;
  }
  const result: LadderMap = { ...algorithm, ...envOverride };
  const agentLadder = join(agentDir(), "tokens-ladder.json");
  if (existsSync(agentLadder)) {
    const data = readJson(agentLadder);
    const raw = data?.roles && typeof data.roles === "object" ? data.roles : data;
    if (raw && typeof raw === "object") {
      for (const role of ALL_ROLES) {
        if (envOverride[role]?.length) continue;
        const list = cleanList((raw as LadderMap)[role]);
        if (list.length) result[role] = list;
      }
    }
  }
  return result;
}
