# pi-tokens.bd

A [Pi](https://pi.dev) extension that registers
[tokens.bd](https://tokens.bd) as a native provider: one API key,
every model your key can use — with real prices, limits, and your
remaining balance built in.

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
  - [Authentication](#authentication)
- [Usage](#usage)
  - [Commands](#commands)
  - [Provider variants](#provider-variants)
- [Known limitations](#known-limitations)
- [Upgrading](#upgrading)
- [Development](#development)
- [Resources](#resources)
- [License](#license)

## Features

- **Live model catalog** — Pi asks tokens.bd which models your key
  may use; only those appear in the `/model` picker, with their
  real prices and limits.
- **No hardcoded model IDs** — when tokens.bd adds, removes, or
  reprices a model, Pi sees the change automatically. No extension
  update, no configuration files to maintain.
- **Balance at a glance** — `/tokens status` shows your plan, usage
  windows, credits, and wallet balance.
- **Cost before you send** — `/tokens count <text>` estimates
  input tokens and cost without sending or billing anything.
- **Works offline** — the last fetched model list is cached, so
  models stay browsable without a connection.

## Requirements

- [Pi](https://pi.dev) installed.
- A tokens.bd API key (`tok_live_...`) — create one at
  [tokens.bd/dashboard/keys](https://tokens.bd/dashboard/keys).

## Installation

Install the extension:

```sh
pi install git:github.com/ashik-maybe/pi-tokens.bd
```

Just trying it out? Run it once without installing:

```sh
pi -e git:github.com/ashik-maybe/pi-tokens.bd
```

Then add your API key — see [Configuration](#configuration).

## Configuration

### Authentication

In Pi, run `/login tokens.bd` and paste your key. Prefer
environment variables (scripts, CI)? Set `TOKENS_API_KEY` instead:

```sh
export TOKENS_API_KEY="tok_live_..."
```

Either works, and one key covers every model and provider variant
below.

> Tip: give your key a monthly spend cap at tokens.bd. The gateway
> enforces it server-side, so a runaway session cannot surprise
> you.

## Usage

Pick a model with `/model` and chat. You will only see models your
key can actually call — nothing you cannot use.

Looking around is free: listing models, checking your balance, and
counting tokens are never billed.

### Commands

- `/tokens status` — plan, usage windows (with reset countdowns),
  credits, wallet balance (in $ and ৳), what pays for your
  requests, your key's spend cap, and details about the model you
  are using. (Pi's footer still shows session tokens and estimated
  cost as usual.)
- `/tokens count <text>` — count the input tokens (and estimate
  the cost) of a prompt before sending it. Nothing is sent or
  billed.

History and charts live at tokens.bd: the
[dashboard usage page](https://tokens.bd/dashboard/usage) offers
30 days of history and a CSV export, and email alerts at
50/75/90/100% of a usage window can be enabled under Notifications
there.

### Provider variants

Behind the scenes, tokens.bd speaks three slightly different
dialects, so the extension registers three provider names that all
use the same key and the same model list:

| Provider | Use it when… |
| --- | --- |
| `tokens.bd` | …in doubt (the default) |
| `tokens.bd-responses` | a model only answers on the Responses endpoint |
| `tokens.bd-messages` | a model only answers on the Anthropic Messages endpoint |

Which models work where depends on their upstream provider. If
you hit an `endpoint_not_supported_for_model` error, switch
provider variant in `/model` — same model, different door.

## Known limitations

- **Offline catalog**: Pi keeps the last model list it fetched, so
  you can still browse and pick models without a connection. New
  prices need a live fetch (`pi update --models` refreshes them).
- **Input types**: images work; PDFs, audio, and video do not
  (yet). Pi can only declare text/image inputs, so models that
  accept more gateway-side cannot say so here.
- **Rare missing prices**: if a model's price is missing
  everywhere, Pi shows $0 but the gateway still bills its real
  price. `/tokens status` tells you how many models are priced.
- **Tool support** is decided by the gateway, not this extension.
  If a model cannot use tools, `/tokens status` labels it
  "no tools".

## Upgrading

Version 1.0.0 simplified everything: the automatic model-picking
features ("ladders" and virtual names such as `tokens.bd/fast`)
were removed — pick a real model in `/model` instead. Old settings
files (`~/.pi/agent/tokens-ladder.json`, `TOKENS_FAST`, …) are
simply ignored; your key and real model choices are unaffected.
See [`CHANGELOG.md`](CHANGELOG.md) for details.

## Development

```sh
git clone https://github.com/ashik-maybe/pi-tokens.bd.git
cd pi-tokens.bd
npm install
./scripts/verify.sh
```

`verify.sh` typechecks the extension, enforces the
no-hardcoded-model-IDs invariant over `src/`, runs the unit tests
in `tests/`, and smoke-tests offline model listing.

## Resources

- tokens.bd documentation: <https://tokens.bd/docs>
- Report a problem:
  <https://github.com/ashik-maybe/pi-tokens.bd/issues>
- Changes by version: [`CHANGELOG.md`](CHANGELOG.md)

## License

MIT — see [`LICENSE`](LICENSE).
