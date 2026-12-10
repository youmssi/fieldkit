# Contributing

Use Node 22.18 or later and pnpm 10.33. Install with `pnpm install --frozen-lockfile`, then run
the checks in `AGENTS.md` §4 before every push.

Work happens on a branch `dnk-<n>-<slug>` from `develop`, one story per branch, squash-merged
once CI is green. Commit messages follow Conventional Commits and end with `Refs: DNK-<n>`.

Test data in this repository is synthetic. Do not add customer data, contracts from a customer's
installation, tokens or credentials to a pull request.
