// Shared primitives: timeouts, tolerant JSON/number helpers, and the
// credential plumbing (`/login` prompt, registry/env resolution).
// The API key is never read from auth.json directly and never logged.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Credential, ProviderAuthInteraction } from "@earendil-works/pi-ai/compat";
import { ALL_PROVIDER_IDS, PROVIDER_ID, timeoutSignal } from "./config.js";

export { timeoutSignal };

export function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function validateApiKey(raw: string): string {
  const key = raw.trim();
  if (!key) throw new Error("API key is required.");
  if (!/^tok_live_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error("Invalid key format. Keys start with tok_live_. Copy one from tokens.bd/dashboard/keys.");
  }
  return key;
}

export async function promptForApiKey(interaction: ProviderAuthInteraction): Promise<string> {
  interaction.signal.throwIfAborted();
  const answer = await interaction.prompt({
    type: "secret",
    message: "Enter your tokens.bd API key (tok_live_...)",
    placeholder: "tok_live_...",
  });
  interaction.signal.throwIfAborted();
  return validateApiKey(answer);
}

export function extractApiKey(credential: Credential | undefined): string | undefined {
  if (!credential) return undefined;
  if (credential.type === "api_key") return credential.key;
  if (credential.type === "oauth") return credential.access;
  const loose = credential as unknown as { key?: string; access?: string };
  return loose.key ?? loose.access;
}

export function agentDir(): string {
  return join(process.env.HOME ?? "", ".pi", "agent");
}

export function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Resolve the tokens.bd key for API commands (usage, count): Pi registry
 * (any of the three provider variants — a key logged into one serves all),
 * then TOKENS_API_KEY env. Never touches auth.json on disk.
 */
export async function resolveApiKey(ctx?: any): Promise<string | undefined> {
  const registry = ctx?.modelRegistry;
  if (registry?.getApiKeyForProvider) {
    for (const pid of ALL_PROVIDER_IDS) {
      try {
        const key = await registry.getApiKeyForProvider(pid);
        if (key) return key;
      } catch { /* try next */ }
    }
  }
  if (registry?.getProviderAuth) {
    for (const pid of ALL_PROVIDER_IDS) {
      try {
        const result = await registry.getProviderAuth(pid);
        if (result?.auth?.apiKey) return result.auth.apiKey;
      } catch { /* try next */ }
    }
  }
  void PROVIDER_ID;
  return process.env.TOKENS_API_KEY || undefined;
}
