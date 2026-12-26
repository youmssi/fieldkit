# Fieldkit — Instructions for coding agents

This file is the single entry point for any coding agent working in this repository. Human
contributors read it too. `CLAUDE.md` imports it and adds what is specific to that tool.

## 1. Read before you write

1. Read this file and `CONTRIBUTING.md`. The engineering guides live in the Studio repository
   (`youmssi/donka`, `docs/engineering/`); they apply here except where this file says otherwise.
2. Read the story (`DNK-<n>`, in `youmssi/donka` → `docs/backlog/`) in full, and
   [ADR-009](https://github.com/youmssi/donka/blob/develop/docs/adr/009-fieldkit-web-from-the-release-contract.md),
   which sets what Fieldkit is.
3. Check the story's dependencies are merged. If one is not, **stop and say so**.
4. Search the code for what already exists before you create anything.
5. For a library you are not sure about, read it in `node_modules/<pkg>/`.

## 2. Project overview

- **Product:** Fieldkit by Donka: step-by-step forms for anyone, in the spirit of Tally, with or
  without Donka (ADR-010). A form comes from a JSON Schema file, from Fieldkit's editor (DNK-97),
  or from the input contract of a release published in Donka Studio; submissions go to a
  webhook, Fieldkit's store (DNK-98) or the Donka Runtime. For a Donka bank, Fieldkit Web has a
  self-service mode for applicants and an assisted mode for branch agents (ADR-009).
- **Contract:** every form is a draft-07 JSON Schema with `x-donka` hints
  (`youmssi/donka` → `docs/artifact-format.md#input-contracts`). Studio merges first when it
  changes.
- **Boundary:** the browser never holds a Runtime token, a webhook key or reaches Studio. Only
  `fieldkit-server` calls the Runtime, Studio's intake route and webhooks.
- **Stack:** TypeScript, Node 22.18+ (types run natively), pnpm workspace. React, shadcn/ui and
  TanStack Form for the interface (Studio's ADR-004 and ADR-005). Uses `import type` for
  type-only imports.

## 3. Hard rules

1. **No AI authorship trace, anywhere**, and no `Co-authored-by` line for a tool.
2. **Conventional Commits** with `Refs: DNK-<n>`.
3. **One story, one branch, merged before the next** (`dnk-<n>-<slug>` from `develop`;
   squash-merge; never commit to `main` or `develop`).
4. **Nothing configured twice.** Fields, types, bounds, allowed values, labels and steps come
   from the form's contract. For a Donka form, a setting that is not in the contract belongs in
   Studio.
5. **The form refuses what the Runtime refuses**: answers are checked against the contract
   itself, never against a copy of its rules.
6. **No secret in the browser.** Runtime tokens, webhook keys and Studio credentials live in
   `fieldkit-server`'s environment only.
7. **Additive changes only** to a published package's API.

## 4. Checks before every push

```bash
pnpm install --frozen-lockfile
pnpm format
pnpm lint
pnpm typecheck
pnpm test:coverage   # the tests, each package held to a 70% line floor
pnpm build
pnpm --filter @donka/fieldkit-web test:e2e
pnpm audit:security
node scripts/check-links.mjs   # relative links and headings of the Markdown pages
```

CI (`.github/workflows/ci.yml`, and `links.yml` for the links) runs the same commands and blocks the merge when one fails.

## 5. Pull requests and releases

- Title = the squash commit title. Body: Summary, Changes, what a user notices, Tests and
  checks, `Refs:`.
- `develop` → `main` through a promotion pull request merged with a **merge commit**.
- On `main`, release-please keeps a release pull request open with the next version and its
  `CHANGELOG.md` entry; merging it tags `vX.Y.Z`, publishes the signed image and brings the
  release back into `develop` (`release.yml`, `back-merge.yml`).

## 6. Repository map

```
packages/core/   @donka/fieldkit-core: contract → form (fields, steps, labels EN/FR), answer checks
packages/ui/     @donka/fieldkit-ui: shadcn/ui components taken from Studio (add more with `pnpm dlx shadcn add`)
packages/react/  @donka/fieldkit-react: the step-by-step form (TanStack Form), messages EN/FR
packages/server/ @donka/fieldkit-server: contracts from the Runtime, full contract check, evaluation, abuse limits, the page
packages/web/    @donka/fieldkit-web: the page an applicant opens (product, form, result); Playwright journey
```
