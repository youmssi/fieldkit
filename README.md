# Fieldkit by Donka

Forms drawn from a decision's input contract. A bank publishes a credit product in
[Donka Studio](https://github.com/youmssi/donka); Fieldkit reads the release's input contract and
shows its questionnaire, in English or French, with the same fields, bounds and allowed values
the [Donka Runtime](https://github.com/youmssi/donka-runtime) enforces. Nothing is configured
twice.

Fieldkit Web has two modes: **self-service**, for an applicant on a phone or a computer, and
**assisted**, for a branch agent filling the form with a client. A bank installs it behind its
DMZ on its own subdomain, or on its internal network only. The design is
[ADR-009](https://github.com/youmssi/donka/blob/develop/docs/adr/009-fieldkit-web-from-the-release-contract.md);
the work is story DNK-93.

## Packages

| Package                  | What it does                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `@donka/fieldkit-core`   | Reads a contract into fields and steps, and checks answers against it                              |
| `@donka/fieldkit-react`  | The step-by-step form an applicant or an agent fills, in English or French                         |
| `@donka/fieldkit-server` | The only part that talks to Donka: serves the page and contracts, checks answers, asks the Runtime |
| `@donka/fieldkit-web`    | The page an applicant opens: the product, its form step by step, the result with a reference       |

## fieldkit-server

`fieldkit-server` reads each product's input contract from the Runtime's rules document
(`GET /api/rules/{project}`), so the form always matches the release the Runtime serves. It
checks a submission against the whole contract with a draft-07 validator (the browser checks the fields it draws without generating code, so the page keeps a strict content security policy), asks the Runtime with its own token, and returns only
the result wording the release publishes (`x-donka.form.result`) with a reference code: nothing
else the decision returns reaches the applicant.

| Variable                                                  | Meaning                                                                      | Default          |
| --------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------- |
| `FIELDKIT_RUNTIME_URL`                                    | The Runtime's internal URL                                                   | required         |
| `FIELDKIT_RUNTIME_TOKEN` or `FIELDKIT_RUNTIME_TOKEN_FILE` | The Runtime token for the products' projects; never sent to the browser      | required         |
| `FIELDKIT_PRODUCTS`                                       | `[{"key":"pret-salarie","project":"credit","decision":"pret-salarie.json"}]` | required         |
| `FIELDKIT_LISTEN`                                         | Address and port                                                             | `127.0.0.1:8070` |
| `FIELDKIT_RATE_LIMIT`                                     | Submissions per client per minute                                            | `20`             |
| `FIELDKIT_TRUSTED_PROXIES`                                | Proxies whose `X-Forwarded-For` names the client, comma-separated            | none             |
| `FIELDKIT_CONTRACT_TTL_SECONDS`                           | How long a contract is reused before it is read again                        | `60`             |
| `FIELDKIT_RUNTIME_TIMEOUT_SECONDS`                        | Timeout for each Runtime call                                                | `10`             |

| Route                                  | Purpose                                                                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                      | Liveness                                                                                                                                                                                          |
| `GET /api/products`                    | The products, with the title their release publishes                                                                                                                                              |
| `GET /api/products/{key}/contract`     | The product's input contract                                                                                                                                                                      |
| `POST /api/products/{key}/submissions` | `{ "answers": { "path": value } }` → `{ reference, outcome, text, documents }`; `422` names the answers the contract refuses, `429` carries `Retry-After`, `503` means the Runtime is unavailable |

## Development

```sh
pnpm install --frozen-lockfile
pnpm test
```

See [AGENTS.md](AGENTS.md) for the checks to run before a pull request. Licensed under MIT.
