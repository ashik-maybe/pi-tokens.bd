# pi-tokens.bd

Pi provider extension for [tokens.bd](https://tokens.bd) — one API key for
coding models behind OpenAI- and Anthropic-compatible endpoints. Modelled
on Pi's built-in OpenRouter provider: authenticate, and Pi lists exactly
the models your key can call, with live prices and limits. No hardcoded
model IDs — models being added, removed, repriced, or retired upstream
need no extension release.

## Install

    pi install git:github.com/ashik-maybe/pi-tokens.bd

Try without installing:

    pi -e git:github.com/ashik-maybe/pi-tokens.bd

## Authenticate

    /login tokens.bd        # paste a tok_live_... key from tokens.bd/dashboard/keys

or set the environment variable (CI/headless):

    export TOKENS_API_KEY="tok_live_..."

Pi resolutions order: stored credential (`/login`) → `TOKENS_API_KEY`.
All three provider variants below share the same key.

## Models

With a key, Pi lists only the models that key may use, fetched live from
the documented `GET /v1/models` (context window, max output, USD pricing
incl. cache buckets, reasoning efforts, input modalities/capabilities,
free-request allowances, retirement dates — all as fields on that
response). The list refreshes on Pi's normal cycle (startup, opening
`/model`, after `/login`, `pi update --models`); the last list is kept
for offline use. If the live payload ever lacks pricing, tokens.bd's
public website feed fills price gaps only — never eligibility.

Pick any model:

    /model tokens.bd/<model-id>

## Endpoints

Base URLs are discovered from tokens.bd's public gateway config
(`https://tokens.bd/api/gateway/config`), falling back to
`https://api.tokens.bd/v1` (OpenAI) and `https://api.tokens.bd`
(Anthropic). Three thin providers expose the same catalog:

| Provider | Wire protocol | Endpoint |
| --- | --- | --- |
| `tokens.bd` | OpenAI Chat Completions | `POST /v1/chat/completions` (default) |
| `tokens.bd-responses` | OpenAI Responses | `POST /v1/responses` |
| `tokens.bd-messages` | Anthropic Messages | `POST /v1/messages` |

Streaming, tool calling, retries, and compaction are Pi's built-in
implementations. Which models serve which endpoint depends on their
upstream provider (see tokens.bd docs); unsupported combinations return
`endpoint_not_supported_for_model`.

## Tracking remaining allowance & cost

Viewing usage is free — listing models, checking usage, and counting
tokens are not billed or metered.

- **Pi footer / `/session`** — session tokens and estimated cost,
  computed locally from token usage × catalog pricing.
- **Footer segment** — while a tokens.bd model is active, the tightest
  plan window, credits, and wallet remaining from tokens.bd's per-response
  headers (`x-tokens-window-*`, `x-tokens-credits-remaining`,
  `x-tokens-wallet-remaining`). The gateway's figures are the truth; a
  plan-paid request's settled charge can differ from Pi's list-price
  estimate (deals, free allowances).
- **`/tokens status`** — plan, windows (reset times), credits, wallet
  (USD + BDT at the published FX rate), amount owed, what pays
  (plan/auto/wallet), account status, bonus, key cap/allowlist, the
  active model's prices (USD + BDT), capabilities, free allowance and
  retirement successor, last-response diagnostics (who actually served
  the request, why the wallet paid, rate-limit remainder, last error),
  and the last request id for support tickets.
- **`/tokens count [--model <id>] <text>`** — input-token count via the
  documented count-tokens endpoint (never billed), labelled
  provider-exact or gateway-estimated per its response header.

History lives at tokens.bd (dashboard usage page, 30-day CSV export,
email alerts at 50/75/90/100% of a window — enable them under
Notifications). Recommended: create the key with a monthly spend cap;
the gateway enforces it server-side.

## Known limits

- Pi chat models declare `text`/`image` input only; models that also
  accept PDF/audio/video gateway-side can't declare those here (use a
  `models.json` override if you need to experiment).
- `capabilities.tools` is informational in Pi — the gateway enforces it
  (`capability_not_supported`, nothing charged).
- If pricing is missing from both feeds, Pi shows $0 for that model
  while the gateway still bills per its catalog; `/tokens status`
  reports priced-model coverage.

## Upgrading from 0.6.x

1.0.0 is a breaking release: the role ladders, virtual router, usage
poller/alerts, and most `/tokens` subcommands were removed in favour of
this thin adapter. `defaultModel: "tokens.bd/fast"` (and similar virtual
names) no longer resolve — pick a real model ID in `/model` instead.
`~/.pi/agent/tokens-ladder.json` and `TOKENS_FAST`/`TOKENS_CODER`/…
env vars are now ignored. Real model configs are unaffected.

## Development

    ./scripts/verify.sh   # tsc + unit tests + offline --list-models smoke

## License

MIT — see [`LICENSE`](LICENSE). Changelog: [`CHANGELOG.md`](CHANGELOG.md).
Tokens.bd docs: <https://tokens.bd/docs>
