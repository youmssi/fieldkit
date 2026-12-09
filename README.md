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

| Package                 | What it does                                                               |
| ----------------------- | -------------------------------------------------------------------------- |
| `@donka/fieldkit-core`  | Reads a contract into fields and steps, and checks answers against it      |
| `@donka/fieldkit-react` | The step-by-step form an applicant or an agent fills, in English or French |

## Development

```sh
pnpm install --frozen-lockfile
pnpm test
```

See [AGENTS.md](AGENTS.md) for the checks to run before a pull request. Licensed under MIT.
