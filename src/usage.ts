// Usage snapshot: one on-demand GET /v1/tokens/usage, rendered verbatim.
// No polling, no local ledger — tokens.bd is the system of record for
// windows, credits, and wallet; history lives in their dashboard/CSV.

import { altHostUrl, getGatewayBases, timeoutSignal } from "./config.js";
import type { CatalogDiagnostic, HeaderSnapshot, ModelDetail } from "./state.js";

export async function fetchUsage(apiKey: string): Promise<any | null> {
  const bases = await getGatewayBases();
  const url = `${bases.openaiBaseUrl}/tokens/usage`;
  const attempt = async (u: string) => {
    const res = await fetch(u, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: timeoutSignal(10_000),
    });
    return res;
  };
  try {
    let res = await attempt(url);
    if (!res.ok && res.status >= 500) {
      const alt = altHostUrl(url);
      if (alt !== url) res = await attempt(alt);
    }
    if (!res.ok) return null;
    return await res.json();
  } catch {
    try {
      const alt = altHostUrl(url);
      if (alt === url) return null;
      const res = await attempt(alt);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }
}

function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function humanTimeLeft(iso: string | undefined): string {
  if (!iso) return "?";
  const target = new Date(iso);
  const diff = target.getTime() - Date.now();
  if (!Number.isFinite(diff)) return iso;
  if (diff <= 0) return "now";
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

export function formatWindow(w: any): string {
  const label = String(w?.label ?? w?.type ?? "window").slice(0, 12).padEnd(12);
  const percent = Math.min(100, Math.max(0, Math.round(num(w?.percentUsed, 0))));
  const used = num(w?.used, 0);
  const limit = num(w?.limit, 0);
  const remaining = w?.remaining !== undefined && w?.remaining !== null ? num(w.remaining, Math.max(0, limit - used)) : Math.max(0, limit - used);
  const unit = String(w?.unit ?? "");
  const filled = Math.round((percent / 100) * 10);
  const bar = "█".repeat(filled) + "░".repeat(10 - filled);
  const money = (n2: number) => (unit === "usd" ? `$${n2.toFixed(2)}` : `${n2}${unit ? ` ${unit}` : ""}`);
  return `${label} ${bar} ${percent}% · ${money(remaining)} left of ${money(limit)} · resets in ${humanTimeLeft(w?.resetsAt ?? "")}`;
}

export interface UsageRenderOptions {
  snapshot?: HeaderSnapshot | null;
  lastRequestId?: string | null;
  lastRetryAfterSeconds?: number | null;
  diagnostic?: CatalogDiagnostic | null;
  currentModel?: { id: string; detail?: ModelDetail } | null;
  lastError?: { code: string; at: string } | null;
}

function formatCurrentModel(id: string, d: ModelDetail): string[] {
  const lines = [`Current model: ${id}`];
  if (d.pricing) {
    let line = `  Price: $${d.pricing.input}/M in · $${d.pricing.output}/M out`;
    if (d.pricing.cacheRead !== undefined) line += ` · cache $${d.pricing.cacheRead}/M`;
    if (d.pricingBdt) line += ` (৳${d.pricingBdt.input} in · ৳${d.pricingBdt.output} out)`;
    lines.push(line);
  }
  lines.push(`  Context: ${d.contextWindow.toLocaleString()} · max output ${d.maxTokens.toLocaleString()}`);
  const accepts = [...new Set([...(d.inputModalities.length ? d.inputModalities : ["text"])])];
  const tools = d.capabilities.tools === true ? "tools yes" : d.capabilities.tools === false ? "tools no" : "tools unknown";
  lines.push(`  Accepts: ${accepts.join(", ")} · ${tools}`);
  if (d.reasoning) {
    lines.push(`  Reasoning: ${d.reasoningEfforts?.length ? `efforts ${d.reasoningEfforts.join(", ")}` : "yes (efforts not listed; gateway-managed)"}`);
  }
  if (d.freeRequests && d.freeRequests.remaining !== undefined) {
    let line = `  Free: ${d.freeRequests.remaining}/${d.freeRequests.limit ?? "?"} left`;
    if (d.freeRequests.period) line += ` per ${d.freeRequests.period}`;
    if (d.freeRequests.resetsAt) line += ` · resets ${d.freeRequests.resetsAt.slice(0, 10)}`;
    if (d.freeRequests.afterLimit === "charge") line += " · then charges";
    else if (d.freeRequests.afterLimit === "block") line += " · then blocks";
    lines.push(line);
  }
  if (d.retiresAt) {
    lines.push(`  Retires: ${d.retiresAt.slice(0, 10)}${d.successor ? ` → successor ${d.successor}` : ""}`);
  }
  return lines;
}

export function formatUsage(usage: any, opts: UsageRenderOptions = {}): string {
  const lines: string[] = [];
  const hasUsage = !!usage && typeof usage === "object" && Object.keys(usage).length > 0;
  // Warnings first: paused/out account state and owed money lead the report.
  const st = usage?.status;
  if (st?.state && st.state !== "ok") {
    lines.push(`Account status: ${st.state}${st.reason ? ` — ${st.reason}` : ""}${st.resumesAt ? ` (resumes ${st.resumesAt})` : ""}`);
  }
  if (usage?.owedUsd != null && Number(usage.owedUsd) > 0) {
    lines.push(`Owed: $${Number(usage.owedUsd).toFixed(2)} (repaid by next top-up or plan renewal)`);
  }
  if (hasUsage) {
    if (usage?.plan) {
      lines.push(`Plan: ${usage.plan.name} (${usage.plan.tier})`);
      if (usage.plan.periodEnd) lines.push(`Period ends: ${usage.plan.periodEnd}`);
    } else {
      lines.push("Plan: pay-as-you-go");
    }
  }
  for (const w of usage?.windows ?? []) lines.push(formatWindow(w));
  const c = usage?.credits;
  if (c && (c.remainingUsd != null || c.budgetUsd != null)) {
    const bits = [`$${Number(c.remainingUsd ?? 0).toFixed(2)} remaining of $${Number(c.budgetUsd ?? 0).toFixed(2)}`];
    if (c.usedUsd != null) bits.push(`used $${Number(c.usedUsd).toFixed(2)}`);
    if (c.availableUsd != null) bits.push(`available $${Number(c.availableUsd).toFixed(2)}`);
    lines.push(`Credits: ${bits.join(" · ")}`);
  }
  const fx = Number(usage?.fx?.usdBdt);
  if (usage?.wallet && usage.wallet.balanceUsd !== null && usage.wallet.balanceUsd !== undefined) {
    let line = `Wallet: $${Number(usage.wallet.balanceUsd).toFixed(2)} USD`;
    if (Number.isFinite(fx) && fx > 0) line += ` (≈ ৳${Math.round(Number(usage.wallet.balanceUsd) * fx)} @ ${fx})`;
    lines.push(line);
  }
  if (usage?.billingMode) {
    lines.push(`Billing: ${usage.billingMode}${opts.snapshot?.paidBy ? ` (last request paid by ${opts.snapshot.paidBy})` : ""}`);
  }
  if (usage?.bonus && usage.bonus.usd != null) {
    lines.push(`Sign-up bonus: $${Number(usage.bonus.usd).toFixed(2)}${usage.bonus.expiresAt ? ` (expires ${usage.bonus.expiresAt})` : ""} — included in wallet balance`);
  }
  if (usage?.key?.monthlySpendCapUsd != null) lines.push(`Key cap: $${usage.key.monthlySpendCapUsd}/mo`);
  if (usage?.key?.allowedModels != null) {
    const allowed = usage.key.allowedModels as string[];
    lines.push(allowed.length > 4
      ? `Allowed models (${allowed.length}): ${allowed.slice(0, 4).join(", ")}, +${allowed.length - 4} more`
      : `Allowed models: ${allowed.length ? allowed.join(", ") : "(none)"}`);
  }
  if (hasUsage && opts.currentModel?.id) {
    if (opts.currentModel.detail) lines.push(...formatCurrentModel(opts.currentModel.id, opts.currentModel.detail));
    else lines.push(`Current model: ${opts.currentModel.id}`);
  }
  const snap = opts.snapshot;
  if (snap?.windowType && snap.windowRemaining !== undefined) {
    let line = `Last response: ${snap.windowType} ${snap.windowRemaining} left${snap.windowReset ? ` (resets ${snap.windowReset})` : ""}`;
    if (snap.paidBy) line += `, paid by ${snap.paidBy}${snap.paidBy === "wallet" && snap.walletReason ? ` (${snap.walletReason})` : ""}`;
    if (snap.modelAlias && snap.resolvedModel) line += `, via ${snap.modelAlias} → ${snap.resolvedModel}`;
    else if (snap.resolvedModel) line += `, served by ${snap.resolvedModel}`;
    if (snap.attempts !== undefined && snap.attempts > 1) line += `, ${snap.attempts} provider attempts`;
    lines.push(line);
  } else if (snap?.resolvedModel || snap?.modelAlias) {
    lines.push(`Last response: served by ${snap.resolvedModel ?? "?"}${snap.modelAlias ? ` (via ${snap.modelAlias})` : ""}`);
  }
  if (snap?.rateLimitRemaining !== undefined) {
    lines.push(`Rate limit: ${snap.rateLimitRemaining} req left this minute${snap.rateLimitLimit !== undefined ? ` of ${snap.rateLimitLimit}` : ""}${snap.rateLimitReset ? ` · resets in ${snap.rateLimitReset}` : ""}`);
  }
  if (opts.lastError) {
    lines.push(`Last error: ${opts.lastError.code} (${opts.lastError.at}) — quote the request id below for support`);
  }
  if (snap?.deprecation) {
    lines.push(`Last model retires: ${snap.deprecation}${snap.successor ? ` — successor: ${snap.successor}` : ""}`);
  }
  const d = opts.diagnostic;
  if (d && d.count > 0) {
    const shortHost = (d.host || "stored snapshot").replace(/^https:\/\//, "").split("/")[0];
    lines.push(`Catalog: ${d.count} models (${d.pricedCount} priced) via ${shortHost} · fetched ${d.at}${d.enrichmentUsed ? " · price gaps filled from tokens.bd website feed" : ""}`);
  } else if (d?.source === "empty") {
    lines.push("Catalog: no models available to this key (no active plan / wallet balance?)");
  }
  if (opts.lastRequestId) lines.push(`Last request id: ${opts.lastRequestId}`);
  if (opts.lastRetryAfterSeconds != null) lines.push(`Last Retry-After: ${opts.lastRetryAfterSeconds}s`);
  if (hasUsage) lines.push("History, charts & per-model allowances: https://tokens.bd/dashboard/usage");
  return lines.join("\n");
}
