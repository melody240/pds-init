---
name: pds-principles
description: Read, follow, check, and maintain docs/PRODUCT.md, docs/DESIGN.md, and docs/SECURITY.md so code changes stay aligned with explicit product, design, and security boundaries.
---

# PDS Principles Workflow

Use this skill in any repository that contains (or wants) the three principle documents popularized by Boris Cherny's Claude Code workflow:

- `docs/PRODUCT.md` — product mission, target users, core workflows, explicit non-goals
- `docs/DESIGN.md` — visual/UX/DX craft standards, component conventions, forbidden anti-patterns
- `docs/SECURITY.md` — real threat model, trust boundaries, explicit non-threats, red lines

## Before Making Changes

1. If any of the three docs are missing, run `npx pds-init` (or `npx pds-init --yes` for a scanned starter draft) and remind the maintainer to fill in `[TODO]` markers.
2. Read all three files before proposing architecture, adding dependencies, changing UI/CLI output, or modifying auth/network/filesystem/database code.
3. Pay special attention to:
   - **Non-goals (`PRODUCT.md`)**: Do not add unrequested features, abstractions, or config flags.
   - **Anti-patterns (`DESIGN.md`)**: Reuse existing tokens/components/output conventions; never violate listed `forbid_patterns`.
   - **Explicit non-threats (`SECURITY.md`)**: Do not generate bloated defensive boilerplate for threats the repository explicitly declares out of scope — focus rigor strictly on the real trust boundaries and red lines.

## While Implementing

- Keep changes minimal and consistent with existing patterns.
- If a change must intentionally cross a `protected_path` or change a product/design/security assumption, update the relevant principle doc in the **same PR** and explain why.
- Never silence a rule with `pds-ignore` without a concise, concrete justification on the same line or immediately above it.

## Before Finishing / Opening a PR

Run both checks:

```bash
npx pds-init check
npx pds-init doctor
```

If `pds-init check` reports `high` or `critical` findings:
- Fix the root cause (remove hardcoded secret, parameterize query, replace unsafe sink, honor design rule).
- Re-run `npx pds-init check` until it passes cleanly.
- For PR comments, generate Markdown with `npx pds-init check --base origin/main --format markdown`.

## Updating Principle Docs

When you notice drift (new framework, new auth layer, new CLI flag, changed threat model):
1. Update the prose sections concisely (keep each doc scannable in under 2 minutes).
2. Keep `updated: YYYY-MM-DD` current in YAML frontmatter.
3. Encode repeatable invariants in frontmatter (`forbid_patterns`, `protected_paths`, `required_files`, `forbid_deps`) so offline deterministic CI checks catch regressions with zero LLM cost.
