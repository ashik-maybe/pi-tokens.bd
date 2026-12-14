import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeModel, parseEnrichment, toPiModel } from "../dist-test/catalog.js";
import { formatHeaderStatus } from "../dist-test/index.js";
import { formatUsage } from "../dist-test/usage.js";
import { validateApiKey } from "../dist-test/utils.js";

const docModel = {
  id: "deepseek/deepseek-v4.1-flash",
  name: "DeepSeek V4.1 Flash",
  context_length: 1000000,
  max_output_tokens: 64000,
  pricing: { input: 0.3, output: 1.2, cache_read: 0.01 },
  pricing_bdt: { input: 36, output: 144 },
  free_requests: { limit: 50, period: "day", after_limit: "charge", remaining: 38, resets_at: "2026-12-16T00:00:00Z" },
  reasoning: true,
  reasoning_efforts: ["low", "medium", "high", "max"],
  input_modalities: ["text", "image", "pdf"],
  capabilities: { image: true, pdf: true, tools: true, audio: false, video: false },
};

test("documented /v1/models shape maps fully", () => {
  const n = normalizeModel(docModel);
  assert.equal(n.contextWindow, 1000000);
  assert.equal(n.maxTokens, 64000);
  assert.deepEqual(n.pricingBdt, { input: 36, output: 144 });
  assert.equal(n.freeRequests.afterLimit, "charge");
  assert.deepEqual(n.pricing.input, 0.3);
  const m = toPiModel(n, "tokens.bd", "https://api.tokens.bd/v1");
  assert.equal(m.cost.cacheRead, 0.01);
  assert.equal(m.cost.cacheWrite, 0.3); // unknown cache-write bills at input price
  assert.deepEqual(m.input, ["text", "image"]);
  assert.equal(m.thinkingLevelMap.low, "low");
  assert.equal(m.thinkingLevelMap.minimal, null);
  assert.equal(m.thinkingLevelMap.max, "max");
  assert.equal(m.label, "free · 38 left");
});

test("website feed fills gaps incl. prices.cacheRead (regression)", () => {
  const enr = parseEnrichment({
    models: [{
      alias: "deepseek/deepseek-v4.1-flash",
      isActive: true,
      contextWindow: 1000000,
      pricing: { inputPricePerMillionUsd: 0.3, outputPricePerMillionUsd: 1.2 },
      prices: { inputPerMillionUsd: 0.3, outputPerMillionUsd: 1.2, cacheReadPerMillionUsd: 0.01 },
      inputModalities: ["text", "image"],
      capabilities: { tools: true, reasoning: null, image: true },
    }],
  });
  const n = normalizeModel({ id: "deepseek/deepseek-v4.1-flash" }, enr.get("deepseek/deepseek-v4.1-flash"));
  assert.equal(n.pricing.cacheRead, 0.01);
  const m = toPiModel(n, "tokens.bd", "https://api.tokens.bd/v1");
  assert.equal(m.cost.cacheRead, 0.01);
  assert.deepEqual(m.input, ["text", "image"]);
});

test("free vs unknown pricing stay distinct; retire metadata labels + ranks", () => {
  const free = normalizeModel({
    id: "x/free-1", context_length: 262000, pricing: { input: 0, output: 0 },
    free_requests: { limit: 50, period: "day", remaining: 38, resets_at: "2026-12-16T00:00:00Z" },
  });
  const fm = toPiModel(free, "tokens.bd", "https://api.tokens.bd/v1");
  assert.match(fm.label, /free · 38 left/);

  const unknown = toPiModel(normalizeModel({ id: "x/unknown-1" }), "tokens.bd", "https://api.tokens.bd/v1");
  assert.equal(unknown.label, undefined);
  assert.equal(unknown.cost.input, 0);

  const retiring = toPiModel(normalizeModel({
    id: "x/old-1", pricing: { input: 1, output: 2 },
    retires_at: "2027-01-15T00:00:00Z", successor: "x/new-1",
    capabilities: { tools: false },
  }), "tokens.bd", "https://api.tokens.bd/v1");
  assert.match(retiring.label, /retires 2027-01-15/);
  assert.match(retiring.label, /no tools/);
  assert.equal(retiring.rank, 1);
});

test("capabilities.image alone enables image input", () => {
  const m = toPiModel(normalizeModel({ id: "x/vision-1", capabilities: { image: true } }), "tokens.bd", "https://api.tokens.bd/v1");
  assert.deepEqual(m.input, ["text", "image"]);
});

test("footer header status formatting", () => {
  // Normal plan-covered turn: human label, no prefix, wallet noise hidden.
  assert.equal(
    formatHeaderStatus({ at: "", windowType: "weekly", windowUnit: "usd", windowLimit: 41, windowRemaining: 15.6, walletRemaining: 12.5 }),
    "week 62% · $15.60 left",
  );
  // Wallet-paid turn shows wallet; low wallet is flagged.
  assert.equal(
    formatHeaderStatus({ at: "", paidBy: "wallet", walletRemaining: 12.5 }),
    "wallet $12.50",
  );
  assert.equal(
    formatHeaderStatus({ at: "", paidBy: "wallet", walletRemaining: 3.2 }),
    "wallet $3.20 ⚠ low",
  );
  assert.equal(
    formatHeaderStatus({ at: "", paidBy: "free", freeRemaining: 37 }),
    "free · 37 left",
  );
  // Exhausted window surfaces the reset countdown.
  const reset = new Date(Date.now() + 3 * 3600_000).toISOString();
  assert.match(
    formatHeaderStatus({ at: "", windowType: "weekly", windowUnit: "usd", windowLimit: 41, windowRemaining: 0, windowReset: reset }),
    /^week exhausted · resets in 3h$/,
  );
  // Requests-unit windows carry their unit.
  assert.equal(
    formatHeaderStatus({ at: "", windowType: "session_5h", windowUnit: "requests", windowLimit: 1000, windowRemaining: 250 }),
    "5h 75% · 250 req left",
  );
  assert.equal(formatHeaderStatus({ at: "" }), undefined);
});

test("usage rendering covers credits/owed/billing/bonus/fx/key", () => {
  const out = formatUsage({
    plan: { name: "Pro Monthly", tier: "monthly", periodEnd: "2027-01-01T00:00:00Z" },
    windows: [{ type: "weekly", label: "Weekly", unit: "usd", limit: 25, used: 9.4, remaining: 15.6, percentUsed: 38, resetsAt: "2099-01-01T00:00:00Z" }],
    wallet: { balanceUsd: 12.5 },
    credits: { budgetUsd: 70, usedUsd: 17.5, remainingUsd: 52.5, availableUsd: 52.4 },
    owedUsd: 1.25,
    billingMode: "auto",
    bonus: { usd: 2, expiresAt: "2027-01-01T00:00:00Z" },
    fx: { usdBdt: 122 },
    key: { monthlySpendCapUsd: 0, allowedModels: null },
  }, { lastRequestId: "req-1" });
  assert.match(out, /Credits: \$52\.50 remaining of \$70\.00/);
  assert.match(out, /Wallet: \$12\.50 USD \(≈ ৳1525 @ 122\)/);
  assert.match(out, /Owed: \$1\.25/);
  assert.match(out, /Billing: auto/);
  assert.match(out, /bonus/i);
  assert.match(out, /Key cap: \$0\/mo/);
  assert.match(out, /Last request id: req-1/);
  // Window rendered as a bar with money + reset.
  assert.match(out, /Weekly\s+████\S{6} 38% · \$15\.60 left of \$25\.00 · resets in/);
  // Warnings lead the report.
  assert.ok(out.indexOf("Owed:") < out.indexOf("Plan:"), "owed should precede plan");
});

test("usage rendering: truncation, warnings-first, honest empty fallback", () => {
  const many = formatUsage({
    plan: null, windows: [], wallet: null,
    status: { state: "paused", reason: "window", resumesAt: "2099-01-01T00:00:00Z" },
    key: { monthlySpendCapUsd: null, allowedModels: ["a/1", "b/2", "c/3", "d/4", "e/5", "f/6"] },
  });
  assert.ok(many.indexOf("Account status: paused") < many.indexOf("Plan:"), "status should lead");
  assert.match(many, /Allowed models \(6\): a\/1, b\/2, c\/3, d\/4, \+2 more/);

  // Empty usage (fetch-failure fallback) must not invent a plan line.
  assert.equal(formatUsage({}), "");
  const fallback = formatUsage({}, {
    snapshot: { at: "", windowType: "weekly", windowUnit: "usd", windowLimit: 41, windowRemaining: 15.6 },
    diagnostic: { at: "2026-12-15T00:00:00Z", host: "https://api.tokens.bd/v1", count: 20, pricedCount: 20, source: "live", enrichmentUsed: false },
  });
  assert.ok(!fallback.includes("Plan:"), "fallback must not fabricate a plan");
  assert.match(fallback, /Last response: weekly 15\.6 left/);
  assert.match(fallback, /Catalog: 20 models \(20 priced\) via api\.tokens\.bd/);
});

test("full-data extras: current model, wallet reason, resolved alias, attempts, rate limit", () => {
  const out = formatUsage(
    { plan: { name: "P", tier: "monthly" }, windows: [], wallet: { balanceUsd: 1 } },
    {
      snapshot: {
        at: "", windowType: "weekly", windowUnit: "usd", windowRemaining: 2, windowReset: "2099-01-01T00:00:00Z",
        paidBy: "wallet", walletReason: "limit", modelAlias: "auto", resolvedModel: "x/served-1",
        attempts: 3, rateLimitRemaining: 44, rateLimitLimit: 60, rateLimitReset: "23s",
      },
      lastError: { code: "window_exhausted", at: "2026-12-15T00:00:00Z" },
      currentModel: {
        id: "x/served-1",
        detail: {
          pricing: { input: 0.3, output: 1.2, cacheRead: 0.01 },
          pricingBdt: { input: 36, output: 144 },
          capabilities: { tools: true, image: true },
          inputModalities: ["text", "image", "pdf"],
          freeRequests: { limit: 50, remaining: 38, period: "day", resetsAt: "2026-12-16T00:00:00Z", afterLimit: "charge" },
          retiresAt: "2027-01-15T00:00:00Z", successor: "x/new-1",
          reasoning: true, reasoningEfforts: ["low", "high"],
          contextWindow: 1000000, maxTokens: 64000,
        },
      },
    },
  );
  assert.match(out, /Current model: x\/served-1/);
  assert.match(out, /Price: \$0\.3\/M in · \$1\.2\/M out · cache \$0\.01\/M \(৳36 in · ৳144 out\)/);
  assert.match(out, /Accepts: text, image, pdf · tools yes/);
  assert.match(out, /Reasoning: efforts low, high/);
  assert.match(out, /Free: 38\/50 left per day · resets 2026-12-16 · then charges/);
  assert.match(out, /Retires: 2027-01-15 → successor x\/new-1/);
  assert.match(out, /paid by wallet \(limit\)/);
  assert.match(out, /via auto → x\/served-1/);
  assert.match(out, /3 provider attempts/);
  assert.match(out, /Rate limit: 44 req left this minute of 60 · resets in 23s/);
  assert.match(out, /Last error: window_exhausted/);
  assert.match(out, /History, charts & per-model allowances: https:\/\/tokens\.bd\/dashboard\/usage/);
});

test("key validation requires tok_live_ prefix", () => {
  assert.equal(validateApiKey(" tok_live_abc123 "), "tok_live_abc123");
  assert.throws(() => validateApiKey("sk-123"));
  assert.throws(() => validateApiKey(""));
});
