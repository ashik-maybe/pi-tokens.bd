// Pi extension entrypoint: a thin tokens.bd adapter, modelled on Pi's
// built-in OpenRouter provider. It registers the three documented wire
// protocols over one live, key-filtered catalog and delegates streaming,
// tool calling, retries, and compaction to Pi's built-in API
// implementations. No routing, ladders, or opinionated model picks —
// the user selects a real model in /model.
//
// Remaining-allowance display is passive: tokens.bd sends window /
// credits / wallet headers on every admitted response, which we render
// as one footer status segment. No polling.

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createProvider } from "@earendil-works/pi-ai/compat";
import {
  PROVIDER_ID,
  PROVIDER_ID_RESPONSES,
  PROVIDER_ID_MESSAGES,
} from "./config.js";
import { promptForApiKey } from "./utils.js";
import { providerApiAndBaseUrl, fetchNativeModels } from "./catalog.js";
import { extensionState, type HeaderSnapshot } from "./state.js";
import { registerTokensCommands } from "./commands.js";
import { humanTimeLeft } from "./usage.js";

function headerVal(headers: any, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof headers.get === "function") {
    const v = headers.get(name);
    return v == null ? undefined : String(v);
  }
  const lower = name.toLowerCase();
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === lower) return String(headers[k]);
  }
  return undefined;
}

function numHeader(headers: any, name: string): number | undefined {
  const v = headerVal(headers, name);
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function successorFromLink(link: string | undefined): string | undefined {
  if (!link) return undefined;
  const m = link.match(/<\/models\/([^>;]+)>\s*;\s*rel="successor-version"/);
  return m ? decodeURIComponent(m[1]) : undefined;
}

const WINDOW_LABELS: Record<string, string> = {
  session_5h: "5h",
  weekly: "week",
  monthly: "month",
  period: "period",
};

export function formatHeaderStatus(s: HeaderSnapshot): string | undefined {
  const parts: string[] = [];
  if (s.paidBy === "free" && s.freeRemaining !== undefined) {
    parts.push(`free · ${s.freeRemaining} left`);
    return parts.join(" · ");
  }
  let hasWindow = false;
  if (s.windowType && s.windowLimit && s.windowLimit > 0 && s.windowRemaining !== undefined) {
    hasWindow = true;
    const pct = Math.min(100, Math.max(0, Math.round(100 * (1 - s.windowRemaining / s.windowLimit))));
    const label = WINDOW_LABELS[s.windowType] ?? s.windowType.replaceAll("_", " ");
    const reset = s.windowReset ? ` · resets in ${humanTimeLeft(s.windowReset)}` : "";
    if (pct >= 100 || s.windowRemaining === 0) {
      parts.push(`${label} exhausted${reset}`);
    } else {
      const left = s.windowUnit === "usd"
        ? `$${s.windowRemaining.toFixed(2)} left`
        : s.windowUnit
          ? `${s.windowRemaining} ${s.windowUnit === "requests" ? "req" : s.windowUnit} left`
          : `${s.windowRemaining} left`;
      parts.push(`${label} ${pct}% · ${left}${pct >= 75 && s.windowReset ? reset : ""}`);
    }
  } else if (s.creditsRemaining !== undefined) {
    parts.push(`credits $${s.creditsRemaining.toFixed(2)} left`);
  }
  // Wallet only when relevant: it paid, nothing else to show, or it's low.
  if (s.walletRemaining !== undefined) {
    const low = s.walletRemaining < 5;
    if (s.paidBy === "wallet" || (!hasWindow && s.creditsRemaining === undefined) || low) {
      parts.push(`wallet $${s.walletRemaining.toFixed(2)}${low ? " ⚠ low" : ""}`);
    }
  }
  return parts.length ? parts.join(" · ") : undefined;
}

export default function (pi: ExtensionAPI) {
  const makeProvider = (id: string, name: string) => {
    const { api, baseUrl } = providerApiAndBaseUrl(id);
    return createProvider({
      id,
      name,
      baseUrl,
      auth: {
        apiKey: {
          name: "Tokens.bd API key",
          login: async (interaction: any) => ({ type: "api_key", key: await promptForApiKey(interaction) }),
          resolve: async ({ ctx, credential, signal }: { ctx: any; credential: any; signal: AbortSignal }) => {
            signal.throwIfAborted();
            if (credential?.key) return { auth: { apiKey: credential.key }, env: credential.env, source: "stored API key" };
            const fromEnv = await ctx.env("TOKENS_API_KEY");
            signal.throwIfAborted();
            if (fromEnv) return { auth: { apiKey: fromEnv }, source: "TOKENS_API_KEY" };
            return undefined;
          },
        },
        // Legacy OAuth-shaped entry so Pi's /login UI lists this provider
        // on versions whose login picker keys off `oauth`. Static key:
        // never refreshes; far-future expiry is a pass-through.
        oauth: {
          name: "Tokens.bd API Key",
          login: async (interaction: any) => {
            const key = await promptForApiKey(interaction);
            return { type: "oauth", refresh: "", access: key, expires: Date.now() + 10 * 365 * 24 * 60 * 60 * 1000 } as any;
          },
          refresh: async (credential: any, signal: AbortSignal) => {
            signal.throwIfAborted();
            return credential;
          },
          toAuth: async (credential: any) => ({ apiKey: credential.access }),
        },
      },
      models: [],
      fetchModels: (ctx: any) => fetchNativeModels(ctx, id),
      api,
    });
  };

  pi.registerProvider(makeProvider(PROVIDER_ID, "Tokens.bd"));
  pi.registerProvider(makeProvider(PROVIDER_ID_RESPONSES, "Tokens.bd (Responses)"));
  pi.registerProvider(makeProvider(PROVIDER_ID_MESSAGES, "Tokens.bd (Messages)"));

  const setStatus = (ctx: any, text: string | undefined) => {
    try { ctx?.ui?.setStatus?.("tokens.bd", text); } catch { /* non-TUI */ }
  };

  // Capture request-id + allowance headers; render the footer segment.
  // The cast is required because Pi's hook types don't include this event.
  pi.on("after_provider_response" as any, async (event: any, ctx: any) => {
    try {
      const headers = event?.headers;
      const id = headerVal(headers, "x-tokens-request-id") ?? headerVal(headers, "x-request-id");
      if (id) extensionState.lastRequestId = id;
      const status = Number(event?.status);
      const retryAfter = numHeader(headers, "retry-after");
      if (Number.isFinite(status) && status >= 200 && status < 400) {
        extensionState.lastRetryAfterSeconds = null;
      } else if (retryAfter !== undefined) {
        extensionState.lastRetryAfterSeconds = retryAfter;
      }
      const snapshot: HeaderSnapshot = {
        at: new Date().toISOString(),
        windowType: headerVal(headers, "x-tokens-window-type"),
        windowUnit: headerVal(headers, "x-tokens-window-unit"),
        windowLimit: numHeader(headers, "x-tokens-window-limit"),
        windowRemaining: numHeader(headers, "x-tokens-window-remaining"),
        windowReset: headerVal(headers, "x-tokens-window-reset"),
        creditsRemaining: numHeader(headers, "x-tokens-credits-remaining"),
        walletRemaining: numHeader(headers, "x-tokens-wallet-remaining"),
        paidBy: headerVal(headers, "x-tokens-paid-by"),
        walletReason: headerVal(headers, "x-tokens-wallet-reason"),
        attempts: numHeader(headers, "x-tokens-attempts"),
        rateLimitLimit: numHeader(headers, "x-ratelimit-limit-requests"),
        rateLimitRemaining: numHeader(headers, "x-ratelimit-remaining-requests"),
        rateLimitReset: headerVal(headers, "x-ratelimit-reset-requests"),
        modelAlias: headerVal(headers, "x-tokens-model-alias"),
        resolvedModel: headerVal(headers, "x-tokens-resolved-model"),
        freeRemaining: numHeader(headers, "x-tokens-free-requests-remaining"),
        freeLimit: numHeader(headers, "x-tokens-free-requests-limit"),
        deprecation: headerVal(headers, "x-tokens-deprecation"),
        successor: successorFromLink(headerVal(headers, "link")),
      };
      if (
        snapshot.windowType !== undefined || snapshot.creditsRemaining !== undefined ||
        snapshot.walletRemaining !== undefined || snapshot.paidBy !== undefined ||
        snapshot.resolvedModel !== undefined || snapshot.rateLimitRemaining !== undefined
      ) {
        extensionState.lastHeaderSnapshot = snapshot;
        setStatus(ctx, formatHeaderStatus(snapshot));
      }
    } catch { /* swallow: display-only hook */ }
  });

  // Display-only last-error capture for /tokens status (no classification,
  // no routing effect): pull the gateway `code` out of Pi's error message.
  pi.on("message_end" as any, async (event: any, _ctx: any) => {
    try {
      const msg = event?.message;
      const provider = String(msg?.provider ?? "");
      if (!provider.startsWith("tokens.bd") && msg?.provider !== undefined) return;
      const errText = typeof msg?.errorMessage === "string" ? msg.errorMessage : "";
      if (errText) {
        const m = errText.match(/"code"\s*:\s*"([A-Za-z0-9_-]{2,64})"/);
        extensionState.lastError = { code: m ? m[1] : (msg?.stopReason ?? "error"), at: new Date().toISOString() };
      } else if (msg?.stopReason === "stop" || msg?.stopReason === "length") {
        extensionState.lastError = null;
      }
    } catch { /* swallow */ }
  });

  // Footer segment belongs to tokens.bd models only.
  pi.on("model_select" as any, async (event: any, ctx: any) => {
    try {
      const provider = String(event?.model?.provider ?? ctx?.model?.provider ?? "");
      if (provider.startsWith("tokens.bd")) {
        if (extensionState.lastHeaderSnapshot) setStatus(ctx, formatHeaderStatus(extensionState.lastHeaderSnapshot));
      } else if (provider) {
        setStatus(ctx, undefined);
      }
    } catch { /* swallow */ }
  });

  registerTokensCommands(pi);
}
