# AGENTS.md

Shared instructions for AI coding agents working in this repository.

<!-- pds-init:start -->
## Project Principles (PRODUCT / DESIGN / SECURITY)

Before proposing architecture changes, writing code, or reviewing PRs, read the three living principle documents in this repository:

- **Product**: `docs/PRODUCT.md` — goals, non-goals, core user workflows, and scope boundaries.
- **Design**: `docs/DESIGN.md` — visual/UX craft standards, component conventions, and forbidden anti-patterns.
- **Security**: `docs/SECURITY.md` — real threat model, trust boundaries, explicit non-threats (do not over-engineer), and red lines.

Before opening a PR or finishing a task, run:

```bash
npx pds-init check
```

If your change intentionally shifts a product, design, or security assumption, update the matching doc in the same PR.
<!-- pds-init:end -->
