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
  reasoning: true,
  reasoning_efforts: ["low", "medium", "high", "max"],
  input_modalities: ["text", "image", "pdf"],
  capabilities: { image: true, pdf: true, tools: true, audio: false, video: false },
};

test("documented /v1/models shape maps fully", () => {
  const n = normalizeModel(docModel);
  assert.equal(n.contextWindow, 1000000);
  assert.equal(n.maxTokens, 64000);
  assert.deepEqual(n.pricing.input, 0.3);
  const m = toPiModel(n, "tokens.bd", "https://api.tokens.bd/v1");
  assert.equal(m.cost.cacheRead, 0.01);
  assert.equal(m.cost.cacheWrite, 0.3); // unknown cache-write bills at input price
  assert.deepEqual(m.input, ["text", "image"]);
  assert.equal(m.thinkingLevelMap.low, "low");
  assert.equal(m.thinkingLevelMap.minimal, null);
  assert.equal(m.thinkingLevelMap.max, "max");
  assert.equal(m.label, undefined);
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
  assert.match(fm.label, /free 38\/50/);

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
  assert.equal(
    formatHeaderStatus({ at: "", windowType: "weekly", windowUnit: "usd", windowLimit: 41, windowRemaining: 15.6, walletRemaining: 12.5 }),
    "tokens.bd: weekly 62% · $15.60 left · wallet $12.50",
  );
  assert.equal(
    formatHeaderStatus({ at: "", paidBy: "free", freeRemaining: 37 }),
    "tokens.bd: free · 37 left",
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
});

test("key validation requires tok_live_ prefix", () => {
  assert.equal(validateApiKey(" tok_live_abc123 "), "tok_live_abc123");
  assert.throws(() => validateApiKey("sk-123"));
  assert.throws(() => validateApiKey(""));
});
