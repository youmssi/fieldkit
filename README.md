![Fieldkit by Donka](.github/assets/banner.svg)

<h1 align="center">Fieldkit by Donka</h1>

<p align="center">
    Step-by-step forms for anyone, with or without Donka
</p>

<p align="center">
    <a href="https://github.com/youmssi/fieldkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/youmssi/fieldkit/ci.yml?branch=develop&label=CI" alt="CI"/></a>
    <a href="https://github.com/youmssi/fieldkit/releases/latest"><img src="https://img.shields.io/github/v/release/youmssi/fieldkit?label=release" alt="Latest release"/></a>
    <a href="https://scorecard.dev/viewer/?uri=github.com/youmssi/fieldkit"><img src="https://api.securityscorecards.dev/projects/github.com/youmssi/fieldkit/badge" alt="OpenSSF Scorecard"/></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-1d4f91" alt="Licence: MIT"/></a>
    <img src="https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=node.js&logoColor=white" alt="Node 22.18 or later"/>
    <a href="docs/image.md"><img src="https://img.shields.io/badge/docker-image-2496ed?logo=docker&logoColor=white" alt="Docker image"/></a>
    <img src="https://img.shields.io/badge/i18n-English%20%C2%B7%20Fran%C3%A7ais-1d4f91" alt="English and French"/>
    <a href="https://github.com/youmssi/donka"><img src="https://img.shields.io/badge/part%20of-Donka-1d4f91" alt="Part of Donka"/></a>
</p>

<p align="center">
    <a href="https://github.com/youmssi/donka-docs">Documentation</a> ·
    <a href="docs/guides/put-a-form-online.md">Put a form online</a> ·
    <a href="docs/server.md">fieldkit-server</a> ·
    <a href="docs/deployment.md">Deployment</a> ·
    <a href="docs/limits.md">Limits</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="SECURITY.md">Security</a>
</p>

## Introduction

Fieldkit is a form tool that stands on its own. It puts a form online in the spirit of Tally: one
question per screen or in pages, in English and French, with a reference code for every
submission, responses to read and export, and a webhook to your own system. Form owners sign in,
share workspaces and build forms in a visual editor. A form is a draft-07 JSON Schema with
`x-donka` hints (labels and help, choices, pages, result wording), so it needs no other service.

Fieldkit can also be a client of [Donka](https://github.com/youmssi/donka), the business rules
management system. A form can then come from a release published in
[Donka Studio](https://github.com/youmssi/donka): Fieldkit reads the release's input contract, so
the questionnaire has the same fields, bounds and allowed values the
[Donka Runtime](https://github.com/youmssi/donka-runtime) enforces, the Runtime decides each
submission, and the request can go to Studio's follow-up queue. Nothing is configured twice.

The design is
[ADR-009](https://github.com/youmssi/donka/blob/develop/docs/adr/009-fieldkit-web-from-the-release-contract.md)
and [ADR-010](https://github.com/youmssi/donka/blob/develop/docs/adr/010-fieldkit-stands-alone.md).

## Features

- **Forms from a contract**: fields, bounds and allowed values read from a Donka release or a
  JSON Schema file, and checked again on the server
- **One question per screen, or pages**: questions that depend on an earlier answer, in English
  and French
- **A decision, never more**: a Donka form is decided by the Runtime, and the respondent sees only
  the result wording the release publishes, labelled non-binding
- **Webhooks**: each submission sent to your own system, signed
- **Workspaces**: form owners sign in, share a workspace with colleagues and build forms in a
  visual editor
- **Responses**: read and export what respondents sent
- **A portal of your own**: your domain, your brand and colours
- **XLSForm**: move a form to and from the format survey teams already use
- **Follow-up in Studio**: requests a Runtime answered go to Studio's follow-up queue, with an
  optional call back the applicant agrees to

## How Fieldkit fits

On its own, Fieldkit needs only its server and, for workspaces, PostgreSQL. Connected to Donka,
the same form reads its questions from a Studio release and gets its answer from the Runtime.

```mermaid
flowchart LR
    respondent["Respondent"] --> page
    subgraph fieldkit["Fieldkit · this repository"]
        page["Form page<br/>fieldkit-web"] --> server["fieldkit-server"]
        editor["Visual editor<br/>and workspaces"] --> server
        server --> db[("PostgreSQL<br/>workspaces, responses")]
    end
    file["JSON Schema file"] -- "form on its own" --> server
    server -- "signed webhook" --> yours["Your system"]
    studio["Donka Studio<br/>(optional)"] -- "release input contract" --> server
    server -- "evaluate" --> runtime["Donka Runtime<br/>(optional)"]
    server -- "follow-up request" --> studio
    style fieldkit fill:#e8eef7,stroke:#1d4f91,stroke-width:2px
```

## Quick start

The image carries a demonstration form, so Fieldkit starts on its own:

```bash
docker run -p 8070:8070 \
  -e FIELDKIT_FORMS='[{"key":"demo","file":"/app/examples/demo.json"}]' ghcr.io/youmssi/fieldkit:latest
```

Open http://localhost:8070. To see Fieldkit connected to Donka Studio and the Runtime, with a form
drawn from a release, run the whole of Donka on your machine in two commands:
[Donka on your machine](https://github.com/youmssi/donka/blob/develop/docs/local.md).

## Packages

| Package                  | What it does                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `@donka/fieldkit-core`   | Reads a contract into fields and steps, and checks answers against it                                |
| `@donka/fieldkit-ui`     | shadcn/ui components, taken from Donka Studio                                                        |
| `@donka/fieldkit-react`  | The form a respondent fills, one question per screen or in pages, in English or French               |
| `@donka/fieldkit-server` | Serves the page and contracts, checks answers, asks the Runtime, delivers webhooks                   |
| `@donka/fieldkit-web`    | The page a respondent opens: the form step by step, then the result or a thank-you, with a reference |

## Stack

| Part      | Technology                                                                                 |
| --------- | ------------------------------------------------------------------------------------------ |
| Language  | TypeScript, Node.js 22.18 or later, a pnpm workspace                                       |
| Server    | Hono on Node, Ajv for JSON Schema, PostgreSQL (pg), nodemailer, ExcelJS for XLSForm        |
| Accounts  | Better Auth, passwords hashed with Argon2                                                  |
| Web pages | React 19, Vite 8, TanStack Form, Tailwind CSS 4, shadcn/ui on Radix, dnd-kit in the editor |
| Image     | One container, signed with cosign                                                          |
| Tests     | Vitest with a 70% line floor, Playwright browser journeys                                  |

## Documentation

| Page                                                                                              | What it covers                                                          |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [Put a form online](docs/guides/put-a-form-online.md) · [FR](docs/guides/put-a-form-online.fr.md) | From a schema or a release to a public link                             |
| [docs/server.md](docs/server.md)                                                                  | What `fieldkit-server` checks and sends, every setting and each feature |
| [docs/image.md](docs/image.md)                                                                    | The container image, its tags, signature and demonstration form         |
| [docs/deployment.md](docs/deployment.md)                                                          | A bank's deployment: a public portal, or the internal network only      |
| [docs/limits.md](docs/limits.md)                                                                  | Measured limits: image size, memory, submissions a second, largest form |
| [SECURITY.md](SECURITY.md)                                                                        | How to report a vulnerability privately                                 |

The product documentation, for the teams that integrate and run Donka, is in
[donka-docs](https://github.com/youmssi/donka-docs).

## Contributing

Read [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md) first. Stories live in the
[Studio backlog](https://github.com/youmssi/donka/tree/develop/docs/backlog); each one gets a
`dnk-<n>-<slug>` branch, squash-merged into `develop`.

```bash
pnpm install --frozen-lockfile
pnpm test:coverage   # every package, with a 70% line floor; accounts tests need FIELDKIT_TEST_DATABASE_URL
pnpm lint && pnpm typecheck && pnpm format
node scripts/check-links.mjs   # every relative link and heading of the Markdown pages
```

The accounts tests run against PostgreSQL when `FIELDKIT_TEST_DATABASE_URL` names a database they
may empty; the browser journeys use `FIELDKIT_E2E_DATABASE_URL`
(`postgres://fieldkit:fieldkit@127.0.0.1:5432/fieldkit_e2e` by default).

## License

MIT, see [LICENSE](LICENSE).
