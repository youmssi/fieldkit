# Fieldkit by Donka

[![CI](https://img.shields.io/github/actions/workflow/status/youmssi/fieldkit/ci.yml?branch=develop&label=CI)](https://github.com/youmssi/fieldkit/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/youmssi/fieldkit)](https://github.com/youmssi/fieldkit/releases)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1d4f91)](LICENSE)
[![Part of Donka](https://img.shields.io/badge/part%20of-Donka-1d4f91)](https://github.com/youmssi/donka)

[Documentation](https://github.com/youmssi/donka-docs) · [Put a form online](docs/guides/put-a-form-online.md) ·
[Deployment](docs/deployment.md) · [Limits](docs/limits.md) · [Security](SECURITY.md) · [Contributing](AGENTS.md)

Step-by-step forms for anyone, in the spirit of Tally, with or without Donka. A form is a draft-07
JSON Schema with `x-donka` hints (labels and help in English and French, choices, pages, result
wording). It comes from one source:

- a **JSON Schema file** you write, for a form that needs no Donka at all;
- a **release published in [Donka Studio](https://github.com/youmssi/donka)**: Fieldkit reads the
  release's input contract, so the questionnaire has the same fields, bounds and allowed values the
  [Donka Runtime](https://github.com/youmssi/donka-runtime) enforces, and nothing is configured
  twice.

Each submission gets a reference code. A Donka form is decided by the Runtime; any form can also
send each submission to a **webhook**, signed. Form owners sign in to workspaces they share with
colleagues, build forms in a visual editor, read and export the responses, and give their portal
their own domain and brand; a form moves to and from XLSForm. The design is
[ADR-009](https://github.com/youmssi/donka/blob/develop/docs/adr/009-fieldkit-web-from-the-release-contract.md)
and [ADR-010](https://github.com/youmssi/donka/blob/develop/docs/adr/010-fieldkit-stands-alone.md).

## Quick start

The image carries a demonstration form, so Fieldkit starts on its own:

```bash
docker run -p 8070:8070 \
  -e FIELDKIT_FORMS='[{"key":"demo","file":"/app/examples/demo.json"}]' ghcr.io/youmssi/fieldkit:latest
```

Open http://localhost:8070. To see Fieldkit connected to Donka Studio and the Runtime, with a
form drawn from a release, run the whole of Donka on your machine in two commands:
[Donka on your machine](https://github.com/youmssi/donka/blob/develop/docs/local.md). A bank's
deployment is in [docs/deployment.md](docs/deployment.md); security reports follow
[SECURITY.md](SECURITY.md).

## Packages

| Package                  | What it does                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `@donka/fieldkit-core`   | Reads a contract into fields and steps, and checks answers against it                                |
| `@donka/fieldkit-ui`     | shadcn/ui components, taken from Donka Studio                                                        |
| `@donka/fieldkit-react`  | The form a respondent fills, one question per screen or in pages, in English or French               |
| `@donka/fieldkit-server` | Serves the page and contracts, checks answers, asks the Runtime, delivers webhooks                   |
| `@donka/fieldkit-web`    | The page a respondent opens: the form step by step, then the result or a thank-you, with a reference |

## fieldkit-server

`fieldkit-server` reads a file form once at start, and a Donka form's contract from the Runtime's
rules document (`GET /api/rules/{project}`), so it always matches the release the Runtime serves.
It checks a submission against the whole contract with a draft-07 validator (the browser checks the
fields it draws without generating code, so the page keeps a strict content security policy). For
a Donka form it asks the Runtime with its own token and returns only the result wording the release
publishes (`x-donka.form.result`): nothing else the decision returns reaches the respondent. A
Donka form's page leaves out identifying fields (`x-donka.identifier`); a file form asks every
field.

Every result is labelled non-binding: it is indicative, and the bank decides once the documents are
checked. A release may publish an indicative cost with the result, read from one more output field
that must be a number: `"cost": { "field": "loan.monthlyPayment", "label": { "en": …, "fr": … },
"unit": { "en": "GNF", "fr": "GNF" } }` under `x-donka.form.result`. It is shown with a favourable
or to-review result, never with an unfavourable one.

Each request sent to Studio carries the result the applicant was shown (`outcome`) and, when the
form asks for a branch, the answer that names it: `"branch": "applicant.branch"` under
`x-donka.form` names that question. Studio files the request under that branch in its follow-up
queue (DNK-81).

With `"callback"` in `FIELDKIT_PORTAL`, the result of a Donka form filled by the applicant offers a
call back: the applicant types a phone number and ticks that consent. `fieldkit-server` sends the
number, the consent text and when it was ticked to Studio (`POST /api/v1/intake/callbacks`, with
the same token as the request), once; it neither keeps nor logs the number. Studio keeps it with
the request and erases it after `DONKA_INTAKE_CALLBACK_DAYS` unless a file is opened on it.

A field with `x-donka.when` (`{ "field": "sector", "equals": "private" }`, or `"in": [ … ]`) is
asked only while that earlier answer holds, and is required then; the contract states the same
rule as a draft-07 `if`/`then` on its root's `allOf`, which Studio writes for a Donka form and you
write yourself in a file form. A field whose condition reads a field the page does not ask is
never asked, and the answers to questions no longer asked are left out of what is sent.

| Variable                                                    | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Default                             |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `FIELDKIT_FORMS`                                            | `[{"key":"contact","file":"/forms/contact.json","webhook":"https://…","layout":"pages"},{"key":"pret-salarie","project":"credit","decision":"pret-salarie.json"}]`; `layout` is `questions` (one per screen) or `pages`, and left out follows the contract's `x-donka.form.layout`, then the mode: one question per screen for the public, pages for a branch agent (DNK-101); `{"catalogue":"credit"}` lists every decision Studio puts in the project's portal (DNK-103), under a key from its path; `FIELDKIT_PRODUCTS` is still read | required                            |
| `FIELDKIT_RUNTIME_URL`                                      | The Runtime's internal URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | required with a Donka form          |
| `FIELDKIT_RUNTIME_TOKEN` or `FIELDKIT_RUNTIME_TOKEN_FILE`   | The Runtime token for the Donka forms' projects; never sent to the browser                                                                                                                                                                                                                                                                                                                                                                                                                                                               | required with a Donka form          |
| `FIELDKIT_STUDIO_URL`                                       | Donka Studio's address: each request a Runtime answered goes to its intake route ([Sending requests to Studio](#sending-requests-to-studio))                                                                                                                                                                                                                                                                                                                                                                                             | none                                |
| `FIELDKIT_STUDIO_TOKEN` or `FIELDKIT_STUDIO_TOKEN_FILE`     | A decision-log token of the Runtime's environment, issued in Studio under Runtimes; never sent to the browser                                                                                                                                                                                                                                                                                                                                                                                                                            | required with `FIELDKIT_STUDIO_URL` |
| `FIELDKIT_WEBHOOK_SECRET` or `FIELDKIT_WEBHOOK_SECRET_FILE` | The key webhook deliveries are signed with                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | required with a webhook             |
| `FIELDKIT_WEBHOOK_RETRY_SECONDS`                            | The wait before each delivery attempt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `0,5,30,120,600`                    |
| `FIELDKIT_LISTEN`                                           | Address and port                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `127.0.0.1:8070`                    |
| `FIELDKIT_RATE_LIMIT`                                       | Submissions per client per minute                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `20`                                |
| `FIELDKIT_TRUSTED_PROXIES`                                  | Proxies whose `X-Forwarded-For` names the client, comma-separated                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | none                                |
| `FIELDKIT_PORTAL`                                           | `{"headline":{"en":"…","fr":"…"},"consent":{"en":"…","fr":"…"},"callback":{"en":"…","fr":"…"}}`: the portal's title, the consent an applicant accepts before starting (none is asked when unset), and the consent ticked to leave a number for a call back after the result (no call back is offered when unset)                                                                                                                                                                                                                         | none                                |
| `FIELDKIT_PUBLIC_HOSTS`                                     | The domains the portal answers on, comma-separated (`forms.bank.example`); any other host gets a "no form here" page                                                                                                                                                                                                                                                                                                                                                                                                                     | any host                            |
| `FIELDKIT_FREE_PLAN`                                        | `true` on a demo hosted on a free plan: the pages say the service sleeps when idle, so the first answer can take a minute                                                                                                                                                                                                                                                                                                                                                                                                                | `false`                             |
| `FIELDKIT_CUSTOM_DOMAINS_TARGET`                            | Hosted Fieldkit: the name owners point their own domains at (`portals.fieldkit.example`); turns on the owners' domains (needs `FIELDKIT_DATABASE_URL`)                                                                                                                                                                                                                                                                                                                                                                                   | none                                |
| `FIELDKIT_CONTRACT_TTL_SECONDS`                             | How long a Donka contract is reused before it is read again                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `60`                                |
| `FIELDKIT_RUNTIME_TIMEOUT_SECONDS`                          | Timeout for each Runtime call and webhook attempt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `10`                                |

| Route                               | Purpose                                                                                                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                   | Liveness                                                                                                                                                                                                                  |
| `GET /health`, `GET /ready`         | Liveness, and readiness (the database, when accounts are on), as every Donka service answers them                                                                                                                         |
| `GET /version`                      | `{"service": "fieldkit", "version": …}`                                                                                                                                                                                   |
| `GET /api/forms`                    | The forms, with their title                                                                                                                                                                                               |
| `GET /api/forms/{key}/contract`     | `{ contract, selfService, decides }`: the form's contract, whether its page leaves out identifying fields, and whether a decision answers it                                                                              |
| `GET /api/forms/{key}/qr.svg`       | A QR code of the form's direct link, `https://<portal>/f/{key}`                                                                                                                                                           |
| `GET /embed.js`                     | Sizes an embedded form's frame to its content                                                                                                                                                                             |
| `POST /api/forms/{key}/submissions` | `{ "answers": { "path": value } }` → `{ reference }`, plus `outcome, text, documents` for a Donka form; `422` names the answers the contract refuses, `429` carries `Retry-After`, `503` means the Runtime is unavailable |

### Sharing a form

Each form has its own address, `https://<portal>/f/{key}`, shown with a QR code on the form's
first screen. A form entry in `FIELDKIT_FORMS` (or a catalogue) may add:

- `"closed": true`, or `"closed": {"en":"…","fr":"…"}`: the form still shows, says it no longer
  takes answers, and the server refuses its submissions with `410`;
- `"embed": ["https://www.bank.example"]`: the sites allowed to show the form in a frame. Paste on
  such a site:

```html
<iframe
  data-fieldkit
  src="https://forms.bank.example/f/contact?embed"
  title="Contact"
  style="width:100%;border:0"
></iframe>
<script src="https://forms.bank.example/embed.js" async></script>
```

Behind a proxy, list it in `FIELDKIT_TRUSTED_PROXIES` so the links use the public host and scheme.

### Form owners' accounts

With a database, form owners sign in at `/account` (DNK-96). People who answer a form never
sign in. Without `FIELDKIT_DATABASE_URL` the server serves forms as before and offers no sign-in.

| Variable                                                            | Meaning                                                                                               |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `FIELDKIT_DATABASE_URL` or `_FILE`                                  | `postgres://…` to PostgreSQL 18 or later; the tables are created or brought up to date at start       |
| `FIELDKIT_AUTH_SECRET` or `_FILE`                                   | At least 32 random characters; session cookies are signed with it                                     |
| `FIELDKIT_PUBLIC_URL`                                               | The address owners open, e.g. `https://forms.bank.example`; links in emails use it                    |
| `FIELDKIT_SMTP_URL` or `_FILE`, `FIELDKIT_MAIL_FROM`                | The mail server (`smtp://` or `smtps://`) and sender of password resets and invitations               |
| `FIELDKIT_OIDC_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` (or `_FILE`) | The organisation's OpenID Connect provider; its redirect URI is `<public URL>/api/auth/callback/oidc` |
| `FIELDKIT_OIDC_NAME`                                                | The provider's name on the sign-in button                                                             |

An owner signs up with an email and a password (at least 12 characters, kept as an Argon2id
hash) or through the provider, matched by its subject. Sign-in attempts are limited per address;
a password reset link works once, for an hour, and ends the account's other sessions. A workspace
has owners, who invite, change roles and remove members, and editors; each change is written to
the `fieldkit_audit` table with who made it.

### Building a form in the editor

With a database, a workspace's owners and editors build forms at `/account` (DNK-97), without
writing a JSON Schema: pages of questions (short or long text, number, email, date, yes or no, one
choice, several choices), each with its wording and help in English and French, whether it is
required, its limits and its choices. Pages, questions and choices are reordered by dragging, with
the keyboard (space, arrows, space) or with their up and down buttons. The form's title, the
screen shown once the answers are sent, and an optional colour of its own are set there too.

The draft is saved as it changes, and kept on the device until the server has it. A preview shows
the form as respondents see it, at a computer's or a phone's width. Publishing takes the draft as a
new version at `/f/<address>`, with its link and the code to embed it on any HTTPS site; the draft
stays private, and each publication is a new version. An address the server's own settings use
stays theirs. A form from Donka Studio or another tool opens read-only. Each change is written to
`fieldkit_audit` (`form.create`, `form.save`, `form.publish`, `form.delete`).

| Route                                                         | Purpose                                                                          |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET`, `POST /api/workspaces/{workspace}/forms`               | The workspace's forms; a new one from `{ key, contract }`                        |
| `GET`, `PUT`, `DELETE /api/workspaces/{workspace}/forms/{id}` | One form's draft; `PUT { contract, key? }` saves it, `409` when the key is taken |
| `POST /api/workspaces/{workspace}/forms/{id}/publish`         | Publishes the draft as the next version; `422` lists what is missing             |

### A workspace's own domain

On a hosted Fieldkit (`FIELDKIT_CUSTOM_DOMAINS_TARGET` set), a workspace's owners add the
organisation's domain on the account page. They prove it with a DNS TXT record
(`_fieldkit.<domain>` holding `fieldkit-verify=<token>`) and point it at the target with a CNAME.
Once proven, the domain shows the workspace's portal: only its published forms, in its brand.
Each step is audited. Editors do not manage domains.

Fieldkit runs behind [Caddy](https://caddyserver.com) with on-demand TLS: Caddy asks
`/api/tls/ask?domain=<domain>` before it obtains a certificate. The answer is `200` only for a
proven domain or one in `FIELDKIT_PUBLIC_HOSTS`, so no certificate is issued for a domain nobody
proved.

```caddyfile
{
	on_demand_tls {
		ask http://fieldkit:8070/api/tls/ask
	}
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy fieldkit:8070
}
```

Set `FIELDKIT_TRUSTED_PROXIES` to Caddy's address so Fieldkit reads the visitor's domain.

| Route                                               | What it does                                             |
| --------------------------------------------------- | -------------------------------------------------------- |
| `GET /api/workspaces/{id}/domains`                  | The workspace's domains, each with its TXT record to add |
| `POST /api/workspaces/{id}/domains`                 | Adds `{ domain }`; `409` when another workspace added it |
| `POST /api/workspaces/{id}/domains/{domain}/verify` | Checks the TXT record; `422 not_proven` until it is seen |
| `DELETE /api/workspaces/{id}/domains/{domain}`      | Removes the domain; Caddy then gets no new certificate   |
| `GET /api/tls/ask?domain=`                          | Caddy's question: `200` for a domain Fieldkit serves     |

### A workspace's brand

A workspace's owners give its forms their own name, logo (SVG, PNG, WebP or JPEG up to 512 KB),
main colour, font, corners and appearance on the account page. A preview shows the change in light
and dark before it is saved, and refuses a colour people could not read (WCAG AA: 4.5:1 for button
text, 3:1 against the page). Editors see it; only owners save it or go back to the installation's
brand, and each change is audited. The workspace's forms then carry it (`/brand.css?form=<key>`);
the portal's list keeps the installation's brand.

| Route                                     | What it does                                                 |
| ----------------------------------------- | ------------------------------------------------------------ |
| `GET /api/workspaces/{id}/brand`          | The workspace's brand and logo, `null` while it uses none    |
| `POST /api/workspaces/{id}/brand/preview` | The theme of a brand, for the preview; `422` with the reason |
| `PUT /api/workspaces/{id}/brand`          | Saves `{ brand, logo }` (owners); a missing `logo` keeps it  |
| `DELETE /api/workspaces/{id}/brand`       | Goes back to the installation's brand (owners)               |

### A form's responses

Fieldkit keeps the responses to the forms built in its editor (DNK-98). A Donka form's
submissions are followed up in Studio, and a form from a file sends them to its webhook. A
workspace's members open them from the form:

- a table, newest first, has a column for each question in the order the form asks them;
- the table filters by the day responses came and searches by reference;
- one response opens in full and can be deleted;
- the CSV export takes what the filter shows.

The export is UTF-8 with a byte order mark and a header row: `reference`, `received_at`,
`version`, then each question's answer name. A list of choices is joined with `; `. A cell starting
with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so a spreadsheet does not
run it as a formula.

Each form keeps its responses 12 months by default, and its editor sets 30 days to 10 years. The
server deletes older ones when it starts, then every hour. Reading, opening, exporting and deleting
responses are written to `fieldkit_audit` with who did it (`form.responses.list`,
`form.response.read`, `form.responses.export`, `form.response.delete`).

| Route                                                                       | Purpose                                                                                        |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/workspaces/{workspace}/forms/{id}/responses`                      | `?from=YYYY-MM-DD&to=YYYY-MM-DD&reference=…&limit=&offset=` → `{ total, responses, contract }` |
| `GET`, `DELETE /api/workspaces/{workspace}/forms/{id}/responses/{response}` | One response in full; deletes it                                                               |
| `GET /api/workspaces/{workspace}/forms/{id}/responses.csv`                  | The CSV export, with the same filters                                                          |

### XLSForm

A form moves to and from [XLSForm](https://xlsform.org), the workbook KoboToolbox and ODK use
(DNK-72). The forms list imports a `.xlsx` as a new draft; the editor, and the route for any form
the server serves, a Donka release's included, export one.

| XLSForm                                             | Fieldkit                                    |
| --------------------------------------------------- | ------------------------------------------- |
| `begin_group` … `end_group`                         | a page (a group inside a group joins it)    |
| `text`, `text` with `appearance` `multiline`        | short text, long text                       |
| `integer`, `decimal`                                | a number, whole numbers only or not         |
| `date`                                              | a date                                      |
| `select_one`, `select_multiple`                     | one choice, several choices                 |
| `select_one` of exactly `yes` and `no`              | yes or no                                   |
| `constraint` of simple bounds                       | smallest, largest, characters at least/most |
| `label`, `hint` (`::English (en)`, `::French (fr)`) | the wording in both languages               |
| `settings`: `form_title`, `form_id`                 | the title and, when free, the address       |

Nothing is dropped silently. Every row, column or construct Fieldkit has no place for (a repeat,
another question type, a `relevant` or `calculation`, a constraint it cannot read, another
language) is listed after the import, with its sheet and row; a renamed answer name is listed too.
An export lists what XLSForm has no place for (the last screen, the form's colour, personal-data
marks) on a `fieldkit_unsupported` sheet. A Donka form's conditions go out as `relevant`.

A workbook is at most 2 MB, and its files may unpack to 32 MB at most: each is unpacked with that
cap before the workbook is read, whatever sizes the archive claims.

| Route                                                | Purpose                                               |
| ---------------------------------------------------- | ----------------------------------------------------- |
| `POST /api/workspaces/{workspace}/forms/import`      | The `.xlsx` as the body → `201 { form, unsupported }` |
| `GET /api/workspaces/{workspace}/forms/{id}/xlsform` | The draft as a workbook                               |
| `GET /api/forms/{key}/xlsform`                       | A served form as a workbook                           |

### Self-service and assisted modes

`FIELDKIT_MODES` lists how a Donka form may be filled: `self_service` (the default), where the
applicant answers alone and the questions that identify a person are left out, and `assisted`,
where a branch agent fills the whole form with the client (DNK-93). Both may be listed, separated
by a comma.

| Variable                    | Meaning                                                                      | Default        |
| --------------------------- | ---------------------------------------------------------------------------- | -------------- |
| `FIELDKIT_MODES`            | `self_service`, `assisted` or both                                           | `self_service` |
| `FIELDKIT_AGENTS_WORKSPACE` | The slug of the workspace whose members are agents; required with `assisted` | none           |

An agent fills pages of questions and the public one question per screen, unless the form says otherwise: its `layout` in `FIELDKIT_FORMS`, or **Questions shown** in the editor.

The assisted mode needs owners' accounts (`FIELDKIT_DATABASE_URL`). An agent is a member of the
agents' workspace who turned on the second step under **Account** (an authenticator app, with
backup codes) and signed in with it in the current session; a session opened without it does not
make an agent. With `self_service` left out, people who are not agents are asked to sign in. The
agent's answers are not kept in the browser; the submission carries the agent's mode and language,
the log names the agent, and with `FIELDKIT_STUDIO_URL` the result offers a link that opens the
request in Studio. Serve an assisted-only Fieldkit on the bank's internal network.

### Sending requests to Studio

With `FIELDKIT_STUDIO_URL`, each request the Runtime answered goes to Donka Studio's intake route
(`POST /api/v1/intake/requests`, [contract](https://github.com/youmssi/donka/blob/develop/docs/intake-route.md)):
the answers, the release and decision, the Runtime's decision id, the reference, the consent and
the decision's result. An administrator issues the token in Studio under **Runtimes**, as for a
Runtime of the same environment; only `fieldkit-server` holds it.

The first attempt is made while the respondent waits. When Studio cannot be reached, the respondent
still gets the decision and the reference; the request is kept and sent again after each wait of
`FIELDKIT_WEBHOOK_RETRY_SECONDS` after the first, with the same reference, which Studio stores once. A request
Studio refuses for good (a revoked token, a release not published to that environment) is logged
with Studio's code and not sent again. Requests kept in memory are lost if the server stops before
Studio takes them; the log names their references.

### Webhooks

Each submission to a form with a webhook is posted there as JSON:
`{ form, reference, submittedAt, answers, outcome, consent }`, with `answers` nested as the contract
describes them, `outcome` `null` for a form without a decision, and `consent` the words the
respondent accepted and when (`{ at, text: { en, fr } }`), or `null` when `FIELDKIT_PORTAL` asks
none. A submission without the consent the portal asks is refused (`400 consent_required`). The header
`Fieldkit-Signature: t=<unix seconds>,v1=<hex>` carries an HMAC-SHA256 of `<t>.<body>` keyed with
`FIELDKIT_WEBHOOK_SECRET`; recompute it and refuse a `t` older than a few minutes. A delivery that
fails is retried after each wait of `FIELDKIT_WEBHOOK_RETRY_SECONDS`, every attempt is logged, and
the respondent never waits for it. Deliveries under way are lost if the server stops; a form built
in the editor keeps its responses in Fieldkit's own store.

Every answer carries an `X-Request-Id` header: the caller's when it is letters, digits, `-` and `_`
(64 at most), a new one otherwise. fieldkit-server passes it to the Runtime and to Studio, writes
it in a JSON log line per request (method, route, status, duration), and adds it to error bodies,
which keep `error` and also carry `code`, `message` and `requestId`. This follows the service
standard Studio, the Runtime and the CLI share.

## The image

For a bank, [docs/deployment.md](docs/deployment.md) shows the two network layouts: a public
portal, and the internal network only, where agents alone fill forms.

`ghcr.io/youmssi/fieldkit` holds `fieldkit-server` and the page it serves; it listens on port
8070 and runs as a user without privileges. `edge` follows `develop`; a release publishes
`X.Y.Z`, `X.Y` and `latest`. Each image has an SBOM and a provenance attestation, has no fixable
high or critical finding when it is published, and a release is signed with cosign:

```bash
cosign verify --key cosign.pub --insecure-ignore-tlog ghcr.io/youmssi/fieldkit:X.Y.Z
docker run -p 8070:8070 -v "$PWD/forms:/forms:ro" \
  -e FIELDKIT_FORMS='[{"key":"contact","file":"/forms/contact.json"}]' ghcr.io/youmssi/fieldkit:X.Y.Z
```

Every setting is an environment variable, as described above; the image sets only
`FIELDKIT_LISTEN=0.0.0.0:8070`.

The image also carries a demonstration form, [`examples/demo.json`](examples/demo.json): a salary
loan pre-qualification in English and French, with fictional answers and no personal data. It
starts Fieldkit on its own, with no database, Runtime or mail service, for instance on a free
hosting plan:

```bash
docker run -p 8070:8070 \
  -e FIELDKIT_FORMS='[{"key":"demo","file":"/app/examples/demo.json"}]' ghcr.io/youmssi/fieldkit:X.Y.Z
```

Answers to it are checked and given a reference, then dropped: no webhook, store or Runtime
receives them. Point `FIELDKIT_FORMS` at a release in Donka later, without changing the image.

## Development

```sh
pnpm install --frozen-lockfile
pnpm test
```

The accounts tests run against PostgreSQL when `FIELDKIT_TEST_DATABASE_URL` names a database they
may empty; the browser journeys use `FIELDKIT_E2E_DATABASE_URL`
(`postgres://fieldkit:fieldkit@127.0.0.1:5432/fieldkit_e2e` by default).

See [AGENTS.md](AGENTS.md) for the checks to run before a pull request. Licensed under MIT.
