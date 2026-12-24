# Contributing to pds-init

Thanks for helping improve **`pds-init`**!

## Read the Three Principle Docs First

Before opening an issue or writing code, read the repository's own principle documents:

1. [`docs/PRODUCT.md`](./docs/PRODUCT.md) — mission, core workflows, and explicit non-goals (zero runtime dependencies, offline-first).
2. [`docs/DESIGN.md`](./docs/DESIGN.md) — CLI ergonomics, output formatting rules, `NO_COLOR` compliance, and bilingual docs parity.
3. [`docs/SECURITY.md`](./docs/SECURITY.md) — real threat model, explicit non-threats (do not add server/SaaS boilerplate), and secret redaction rules.

## Development Workflow

Requirements: **Node.js >= 20** and **git**.

```bash
npm install
npm run typecheck
npm run build
npm test
```

Before opening a pull request, run the tool on itself:

```bash
node dist/cli.js doctor --min-score 95
node dist/cli.js check
```

## Guidelines

- **Zero runtime dependencies**: Keep `"dependencies"` absent/empty in `package.json`; rely on Node.js >= 20 built-in modules.
- **Tests required**: Add or update Vitest coverage in `tests/` for every scanner, rule parser, diff checker, doctor, or CLI flag change.
- **Synthetic test secrets**: Never commit real tokens or literal secret strings that trigger secret scanners — construct synthetic fixtures dynamically in tests (e.g., `'AKIA' + '1234567890ABCDEF'`).
- **Bilingual READMEs**: When changing CLI flags, frontmatter keys, or quickstart usage, update both `README.md` and `README.zh-CN.md`.
- **Updating principles**: If a PR intentionally shifts a product, design, or security boundary, update the matching `docs/*.md` file and its `updated:` date in the same PR.
