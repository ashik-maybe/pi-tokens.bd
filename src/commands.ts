// /tokensbd commands: direct wrappers over documented endpoints only.
//   status — GET /v1/tokens/usage (free, unmetered)
//   count  — POST /v1/messages/count_tokens (never billed; may be an
//            estimate — the x-tokens-estimated header says which)

import { getGatewayBases, timeoutSignal } from "./config.js";
import { resolveApiKey } from "./utils.js";
import { fetchUsage, formatUsage } from "./usage.js";
import { extensionState } from "./state.js";

export function registerTokensCommands(pi: any): void {
  async function statusHandler(_args: any, ctx: any) {
    const apiKey = await resolveApiKey(ctx);
    if (!apiKey) {
      ctx.ui.notify("Run /login tokens.bd first (or set TOKENS_API_KEY).", "warning");
      return;
    }
    const usage = await fetchUsage(apiKey);
    const current: any = ctx?.model ?? ctx?.currentModel;
    const currentIsTokens = typeof current?.provider === "string" && current.provider.startsWith("tokens.bd") && typeof current?.id === "string";
    const opts = {
      snapshot: extensionState.lastHeaderSnapshot,
      lastRequestId: extensionState.lastRequestId,
      lastRetryAfterSeconds: extensionState.lastRetryAfterSeconds,
      diagnostic: extensionState.diagnostics,
      lastError: extensionState.lastError,
      currentModel: currentIsTokens ? { id: current.id, detail: extensionState.modelDetails[current.id] } : null,
    };
    if (!usage) {
      const fallback = formatUsage({}, opts);
      ctx.ui.notify(fallback ? `Failed to fetch usage from tokens.bd. Last known:\n${fallback}` : "Failed to fetch usage from tokens.bd (network or key).", "error");
      return;
    }
    ctx.ui.notify(formatUsage(usage, opts), "info");
  }

  async function countHandler(args: any, ctx: any) {
    const parts = (args ?? []).map(String);
    let modelArg: string | undefined;
    const textParts: string[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part === "--model") { modelArg = parts[i + 1]?.trim(); i += 1; continue; }
      if (part.startsWith("--model=")) { modelArg = part.slice("--model=".length).trim(); continue; }
      if (part.startsWith("--")) continue;
      textParts.push(part);
    }
    const text = textParts.join(" ").trim();
    if (!text) {
      ctx.ui.notify("Usage: /tokensbd count [--model <id>] <text>", "warning");
      return;
    }
    // Local guard only: counting has its own server-side throttle
    // (600/min/key) and a 32MB body cap; 8k chars keeps accidents cheap.
    if (text.length > 8000) {
      ctx.ui.notify("Text too large — split and retry.", "warning");
      return;
    }
    const apiKey = await resolveApiKey(ctx);
    if (!apiKey) {
      ctx.ui.notify("Run /login tokens.bd first (or set TOKENS_API_KEY).", "warning");
      return;
    }
    const current: any = ctx?.model ?? ctx?.currentModel;
    const currentIsTokens = typeof current?.provider === "string" && current.provider.startsWith("tokens.bd");
    const model = modelArg?.trim() || (currentIsTokens ? String(current.id ?? "") : "") || undefined;
    if (!model) {
      ctx.ui.notify("No model: select a tokens.bd model or pass --model <id> (see /model). Counting only works against the model you'll send.", "warning");
      return;
    }
    try {
      const bases = await getGatewayBases();
      const res = await fetch(`${bases.anthropicBaseUrl}/v1/messages/count_tokens`, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({ model, messages: [{ role: "user", content: text }] }),
        signal: timeoutSignal(10_000),
      });
      const estimated = res.headers.get("x-tokens-estimated") === "true";
      const raw: any = await res.json().catch(() => undefined);
      if (!res.ok) {
        const code = String(raw?.error?.code ?? raw?.code ?? `HTTP ${res.status}`);
        const message = raw?.error?.message ?? raw?.message ?? "count failed";
        ctx.ui.notify(`count failed: ${code} — ${message}`, "error");
        return;
      }
      const inputTokens = Number(raw?.input_tokens ?? 0);
      const kind = estimated ? "estimated by gateway (no native counter for this model)" : "provider-exact";
      let msg = `${model}: input_tokens=${inputTokens} (${kind}, not billed)`;
      const price = extensionState.modelPricing[model];
      if (price) msg += `\nInput cost ≈ $${((inputTokens * price.input) / 1_000_000).toFixed(5)} USD at $${price.input}/M`;
      ctx.ui.notify(msg, "info");
    } catch (err) {
      ctx.ui.notify(`count failed: ${(err as Error).message || "(network)"}`, "error");
    }
  }

  pi.registerCommand("tokensbd", {
    description: "tokens.bd: /tokensbd status (plan/windows/wallet) | count (input tokens)",
    handler: async (args: any, ctx: any) => {
      const raw: string = Array.isArray(args) ? args.join(" ") : String(args ?? "");
      const parts = raw.trim().split(/\s+/).filter(Boolean);
      const mode = (parts[0] ?? "status").toLowerCase();
      try {
        if (mode === "status") return await statusHandler(parts.slice(1), ctx);
        if (mode === "count") return await countHandler(parts.slice(1), ctx);
        ctx.ui.notify("Usage: /tokensbd status | /tokensbd count [--model <id>] <text>", "info");
      } catch (err) {
        try { ctx.ui.notify(`/tokensbd ${mode} failed: ${(err as Error).message || String(err)}`, "error"); } catch { /* ignore */ }
      }
    },
  });
}
