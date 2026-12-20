# Deploying Fieldkit for a bank

Fieldkit runs as one container, `ghcr.io/youmssi/fieldkit` ([The image](../README.md#the-image)),
next to Donka's Runtime and Studio. A bank chooses one of two network layouts:

- **public portal**: applicants answer from the internet, and branch agents may use the same
  portal;
- **internal network only**: only branch agents fill forms, with the client, from a branch
  browser.

In both layouts the browser never reaches the Runtime or Studio. `fieldkit-server` holds their
tokens and makes the only two calls that cross into the internal zone:

- to the Runtime, `GET {FIELDKIT_RUNTIME_URL}/api/rules/{project}` for the contract and
  `POST …/api/projects/{project}/evaluate/{decision}` for the decision;
- to Studio, `POST {FIELDKIT_STUDIO_URL}/api/v1/intake/requests` for the request.

## Layout 1: a public portal

```
 Internet                 DMZ                                  Internal zone
┌──────────┐  HTTPS 443  ┌──────────────┐  HTTP 8070  ┌──────────────────┐  ┌─────────┐
│ applicant├────────────►│ reverse proxy├────────────►│  fieldkit-server ├─►│ Runtime │
│ browser  │             │ (TLS, WAF)   │             │                  │  └─────────┘
└──────────┘             └──────────────┘             │                  │  ┌─────────┐
                                                      │                  ├─►│ Studio  │
┌──────────┐  HTTPS (internal network)                │                  │  └─────────┘
│ branch   ├─────────────────────────────────────────►│                  │  ┌──────────┐
│ browser  │                                          └────────┬─────────┘  │PostgreSQL│
└──────────┘                                                   └───────────►└──────────┘
```

- The reverse proxy terminates TLS for the portal's domain and forwards to port 8070. List it in
  `FIELDKIT_TRUSTED_PROXIES` so each client's address, which limits submissions, is the
  applicant's, and set `FIELDKIT_PUBLIC_HOSTS` to the portal's domain.
- `FIELDKIT_MODES=self_service` serves applicants alone. Add `assisted` (and
  `FIELDKIT_AGENTS_WORKSPACE`) to let agents use the same portal; they sign in with their second
  step under `/account`.
- The firewall lets the container reach the Runtime and Studio on their internal addresses, and
  PostgreSQL when owners' accounts are on. Nothing in the internal zone is reachable from the
  DMZ except through `fieldkit-server`.

```bash
FIELDKIT_MODES=self_service,assisted
FIELDKIT_AGENTS_WORKSPACE=agences
FIELDKIT_PUBLIC_HOSTS=demandes.banque.example
FIELDKIT_PUBLIC_URL=https://demandes.banque.example
FIELDKIT_TRUSTED_PROXIES=10.10.0.5
FIELDKIT_RUNTIME_URL=http://runtime.internal:8080
FIELDKIT_RUNTIME_TOKEN_FILE=/run/secrets/runtime-token
FIELDKIT_STUDIO_URL=https://studio.internal
FIELDKIT_STUDIO_TOKEN_FILE=/run/secrets/studio-token
FIELDKIT_DATABASE_URL_FILE=/run/secrets/database-url
FIELDKIT_AUTH_SECRET_FILE=/run/secrets/auth-secret
FIELDKIT_PORTAL={"headline":{"en":"Your requests online","fr":"Vos demandes en ligne"},"consent":{"en":"…","fr":"…"},"callback":{"en":"…","fr":"…"}}
```

The public portal asks no document and no identity or account number: a Donka form's page leaves
out the fields marked `x-donka.identifier`, and no form takes a file. Submissions and call-back
numbers share the per-address request limit (`FIELDKIT_RATE_LIMIT`), and a hidden field turns
away automated clients. A call-back number goes straight to Studio, which erases it after
`DONKA_INTAKE_CALLBACK_DAYS` unless a file is opened on the request.

## Layout 2: the internal network only

```
 Branches (internal network)                Internal zone
┌──────────┐  HTTPS 443  ┌──────────────┐  HTTP 8070  ┌──────────────────┐  ┌─────────┐
│ branch   ├────────────►│ reverse proxy├────────────►│  fieldkit-server ├─►│ Runtime │
│ browser  │             │ (TLS)        │             │                  │  └─────────┘
└──────────┘             └──────────────┘             │                  │  ┌─────────┐
                                                      │                  ├─►│ Studio  │
                                                      └────────┬─────────┘  └─────────┘
                                                               │            ┌──────────┐
                                                               └───────────►│PostgreSQL│
                                                                            └──────────┘
```

- Nothing is published on the internet. The portal's name resolves only on the bank's network,
  with a certificate from the bank's own authority.
- `FIELDKIT_MODES=assisted` turns the self-service mode off: someone who is not a signed-in agent
  is asked to sign in, and the contract and submission routes refuse them (`self_service_off`).
- An agent is a member of the workspace named by `FIELDKIT_AGENTS_WORKSPACE` who turned on the
  second sign-in step and used it in the current session. With `FIELDKIT_OIDC_*`, agents sign
  in with the bank's identity provider, then give their second step.
- The agent fills the whole form with the client, the questions that identify a person included;
  the result links to the request in Studio.

```bash
FIELDKIT_MODES=assisted
FIELDKIT_AGENTS_WORKSPACE=agences
FIELDKIT_PUBLIC_HOSTS=demandes.banque.internal
FIELDKIT_PUBLIC_URL=https://demandes.banque.internal
FIELDKIT_TRUSTED_PROXIES=10.20.0.5
FIELDKIT_RUNTIME_URL=http://runtime.internal:8080
FIELDKIT_RUNTIME_TOKEN_FILE=/run/secrets/runtime-token
FIELDKIT_STUDIO_URL=https://studio.internal
FIELDKIT_STUDIO_TOKEN_FILE=/run/secrets/studio-token
FIELDKIT_DATABASE_URL_FILE=/run/secrets/database-url
FIELDKIT_AUTH_SECRET_FILE=/run/secrets/auth-secret
```

## Flows to open

| From              | To                                | Port    | Layout  | Why                                  |
| ----------------- | --------------------------------- | ------- | ------- | ------------------------------------ |
| Internet          | reverse proxy                     | 443     | 1       | Applicants open the portal           |
| Branch network    | reverse proxy                     | 443     | 1, 2    | Agents open the portal               |
| Reverse proxy     | `fieldkit-server`                 | 8070    | 1, 2    | The portal and its API               |
| `fieldkit-server` | Runtime                           | its own | 1, 2    | Contracts and decisions              |
| `fieldkit-server` | Studio                            | its own | 1, 2    | Requests and call-back numbers       |
| `fieldkit-server` | PostgreSQL                        | 5432    | 1, 2    | Accounts, stored forms and responses |
| `fieldkit-server` | SMTP, identity provider, webhooks | theirs  | as used | Password resets, sign-in, deliveries |

## Before going live

1. Verify the image's signature with `cosign verify` ([The image](../README.md#the-image)).
2. In Studio, issue a Runtime token for the forms' environment, and a decision-log token for
   `FIELDKIT_STUDIO_TOKEN` (**Runtimes**).
3. Create the agents' workspace and invite the agents; each turns on the second step under
   **Account**.
4. Open a form as an agent: the banner names the agent, and the result opens the request in
   Studio. In layout 2, open it without signing in: the page asks you to sign in as an agent.
