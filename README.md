<div align="center">

# ⚡ pi-tokens.bd

**One key. Every model your plan unlocks. Zero upkeep.**

[![verify](https://github.com/ashik-maybe/pi-tokens.bd/actions/workflows/verify.yml/badge.svg)](https://github.com/ashik-maybe/pi-tokens.bd/actions/workflows/verify.yml)
[![release](https://img.shields.io/github/v/tag/ashik-maybe/pi-tokens.bd?label=release)](https://github.com/ashik-maybe/pi-tokens.bd/releases)
[![license](https://img.shields.io/github/license/ashik-maybe/pi-tokens.bd)](LICENSE)

A tiny [Pi](https://pi.dev) extension that makes [**tokens.bd**](https://tokens.bd)
feel native: your key, your models, your real prices — straight in the
`/model` picker, with your wallet never more than one command away.

</div>

---

## ✨ Why you'll love it

- 🎛️ **A catalog that keeps itself fresh** — Pi asks tokens.bd which models
  your key may use. New model? Retired model? Price change? It just shows
  up. No config files, no extension updates, no tears.
- 🎯 **Only models you can actually call** — the picker never teases you
  with a model your key can't use, and every entry carries its real price
  and limits.
- 👛 **Your balance, at a glance** — `/tokens status` shows your plan,
  usage windows with reset countdowns, credits, wallet (in $ and ৳), what
  paid for your last request, and your key's spend cap.
- 🧮 **Count before you send** — `/tokens count <text>` estimates a
  prompt's input tokens and cost before you spend a single byte. Free,
  always.
- 🚪 **One key, three doors** — OpenAI-compatible, Responses, and
  Anthropic Messages endpoints, all under the same key (details below).
- ✈️ **Works offline** — the last fetched catalog is cached, so models
  stay browsable without a connection.
- 🧱🚫 **No hardcoded model IDs. Ever.** — not as a promise, as a
  CI-enforced invariant. The catalog always comes live from the gateway.

## 🚀 60-second setup

**1. Install**

```sh
pi install git:github.com/ashik-maybe/pi-tokens.bd
```

Just visiting? `pi -e git:github.com/ashik-maybe/pi-tokens.bd` runs it
once, no install required.

**2. Add your key** — inside Pi:

```
/login tokens.bd
```

…or via environment variable, if scripts and CI are your thing:

```sh
export TOKENS_API_KEY="tok_live_..."
```

Grab a key at [tokens.bd/dashboard/keys](https://tokens.bd/dashboard/keys).
One key covers everything below.

> [!TIP]
> Set a monthly spend cap on your key at tokens.bd. The gateway enforces
> it server-side — a runaway session can't surprise your wallet.

**3. Pick a model and chat**

```
/model
```

That's it. Happy hacking 🎉

## 🎮 Commands worth knowing

| Command | What it does |
| --- | --- |
| `/tokens status` | plan, usage windows with reset countdowns, credits, wallet ($/৳), what pays for your requests, spend cap, current-model notes |
| `/tokens count <text>` | input tokens + estimated cost for a prompt — nothing sent, nothing billed |
| `/tokens count --model <id> <text>` | same, priced against a specific model |

`/tokens` on its own is just shorthand for `/tokens status`.

A taste (illustrative output):

```
/tokens count Summarize this repo in three bullets
→ deepseek-v4-flash: input_tokens=9 (provider-exact, not billed)
  Input cost ≈ $0.00003 USD at $3.40/M
```

And `/tokens status` answers the eternal question — _"how much have I
burned?"_ — with your plan, usage windows, credits, wallet balance in
dollars and taka, and what your last request was paid with.

> [!NOTE]
> Browsing models, checking your balance, and counting tokens are
> **never billed**. Only actual inference costs money.

## 🚪 One key, three doors

tokens.bd speaks three slightly different dialects, so the extension
registers three provider names — same key, same live catalog:

| Provider | Reach for it when… |
| --- | --- |
| `tokens.bd` | in doubt — the default door |
| `tokens.bd-responses` | a model only answers on the Responses endpoint |
| `tokens.bd-messages` | a model only answers on the Anthropic Messages endpoint |

Hit an `endpoint_not_supported_for_model` error? Same model, different
door — switch provider variant in `/model` and carry on.

## ⚠️ Small print

- **Offline prices can go stale** — Pi keeps the last catalog it fetched,
  so you can keep browsing without a connection. Refresh the numbers
  anytime with `pi update --models`.
- **Text & images only** — images work; PDFs, audio, and video aren't
  declarable in Pi yet, even if the gateway would accept them.
- **Rare $0 prices** — if a model's price is missing everywhere, Pi shows
  $0 but the gateway still bills its real price. `/tokens status` reports
  how many models are priced.
- **Tool support** is the gateway's call, not this extension's. Models
  that can't use tools are labeled as such in `/tokens status`.

## ⬆️ Coming from 1.0?

Version 1.0.0 simplified everything: the old automatic model-picking
("ladders", virtual names like `tokens.bd/fast`) is gone — pick a real
model in `/model` instead. Old settings (`~/.pi/agent/tokens-ladder.json`,
`TOKENS_FAST`, …) are simply ignored; your key and model choices are
untouched. Details in [`CHANGELOG.md`](CHANGELOG.md).

## 🛠️ For hackers

```sh
git clone https://github.com/ashik-maybe/pi-tokens.bd.git
cd pi-tokens.bd
npm install
./scripts/verify.sh
```

`verify.sh` typechecks the extension, enforces the no-hardcoded-model-IDs
rule over `src/`, runs the test suite, and smoke-tests offline model
listing. The green badge up top guarantees the sparkle is load-bearing.

## 🔗 Resources

- 📚 tokens.bd documentation — <https://tokens.bd/docs>
- 📊 30 days of usage history and CSV export at the
  [dashboard](https://tokens.bd/dashboard/usage) — plus optional email
  alerts at 50/75/90/100% of a usage window, under Notifications there
- 🐛 Report a problem — <https://github.com/ashik-maybe/pi-tokens.bd/issues>
- 📜 Changes by version — [`CHANGELOG.md`](CHANGELOG.md)

---

<div align="center">

Made with ⚡ for people who'd rather chat than configure.

📄 MIT — see [`LICENSE`](LICENSE).

</div>
