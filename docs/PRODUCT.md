---
principle: product
version: 1
updated: 2026-12-24
required_files:
  - 'package.json'
  - 'README.md'
  - 'README.zh-CN.md'
  - 'CHANGELOG.md'
  - 'CONTRIBUTING.md'
  - 'LICENSE'
  - 'action.yml'
  - 'skills/pds-principles/SKILL.md'
protected_paths: []
forbid_deps: []
---

# PRODUCT.md — pds-init

> Product principles for **pds-init** (TypeScript · Node.js ESM · zero runtime dependencies).
> Read this before adding features, changing CLI flags, or adding dependencies.

## Mission

Help any software team or solo developer bootstrap, maintain, and enforce `docs/PRODUCT.md`, `docs/DESIGN.md`, and `docs/SECURITY.md` in under 30 seconds — so humans and AI coding agents share explicit product, design, and security boundaries instead of relying on silent assumptions.

## Target Users

- Maintainers and engineers adopting Claude Code, Cursor, Codex, or Antigravity on production repositories.
- Open-source teams who want lightweight PR guardrails (GitHub Action + Markdown comments) without paying for or configuring an LLM API key.

## Core Workflows

- **Bootstrap (`npx pds-init`)**: Scan repo manifests, stack, UI tools, and security signals; generate tailored principle docs (interactive 4-question flow or `--yes`); idempotently link `CLAUDE.md`, `AGENTS.md`, or `.cursorrules`.
- **Verify (`npx pds-init check`)**: Enforce deterministic built-in security rules and custom YAML frontmatter rules against git diffs offline, with optional `--ai` semantic review and text/JSON/Markdown outputs.
- **Maintain (`npx pds-init doctor`)**: Score doc presence, completeness, executable rules, agent-file wiring, and git drift on a 0–100 scale.

## Explicit Non-Goals (Out of Scope)

- No hosted SaaS backend, telemetry, user accounts, or dashboard UI.
- No heavy runtime dependency tree or native binary compilation.
- No plugin marketplace or arbitrary third-party JS rule execution.
- No mandatory LLM API key — core scanning, generation, rule checking, and health scoring must always work fully offline.

## Product Rules (For Humans & AI Agents)

- **MUST** keep runtime `dependencies` in `package.json` at zero (use Node.js >=20 built-ins).
- **MUST** keep CLI flags, JSON `schemaVersion: 1` fields, and exit codes (`0` pass, `1` check failure, `2` usage/config error) stable and documented.
- **MUST** ship tests covering every scanner, rule, diff, doctor, or CLI behavior change.
- **NEVER** send repository contents or diffs to any external endpoint unless the user explicitly passes `--ai`.
- **DO NOT** add configuration files beyond YAML frontmatter inside the three principle docs unless a concrete user need justifies it.
