# pds-init

**Bootstrap and enforce `PRODUCT.md`, `DESIGN.md`, and `SECURITY.md` for humans and AI coding agents — zero runtime dependencies, zero mandatory API keys.**

[English](./README.md) · [简体中文](./README.zh-CN.md)

![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![Zero Runtime Deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

---

## Why `PRODUCT.md`, `DESIGN.md`, and `SECURITY.md`?

As **Boris Cherny** (creator of Claude Code) highlighted, AI coding agents can move remarkably fast — yet without explicit repository-level principles, they silently fall back to their own defaults:

- Without **`docs/PRODUCT.md`**, agents guess feature logic, expand scope, and invent unrequested abstractions.
- Without **`docs/DESIGN.md`**, generated UI and CLI output drift from your visual language, tokens, and ergonomics.
- Without **`docs/SECURITY.md`**, agents assume worst-case threat models and generate **overly conservative, bloated defensive code** — while still missing the trust boundaries that *actually* matter to your team.

**`pds-init`** turns that best practice into a 30-second workflow with automated PR guardrails:

1. **`pds-init`** scans your codebase offline and scaffolds tailored principle docs + idempotent links in `CLAUDE.md`, `AGENTS.md`, or `.cursorrules`.
2. **`pds-init check`** enforces built-in security guardrails and your docs' YAML frontmatter rules on every `git diff` (with optional `--ai` semantic review).
3. **`pds-init doctor`** scores doc completeness, rule coverage, agent wiring, and git drift from `0–100`.

---

## 30-Second Quickstart

```bash
# 1. Generate docs/{PRODUCT,DESIGN,SECURITY}.md and link agent files
npx pds-init --yes            # or run `npx pds-init` for a 4-question interactive wizard

# 2. Check doc readiness & drift (0-100 health score)
npx pds-init doctor

# 3. Check your git diff against principles & built-in security rules
npx pds-init check
```

No install required. No config files to learn. **Zero runtime dependencies.** Works on Node.js >= 20 across TypeScript/JavaScript, Python, Rust, and Go repositories.

---

## What It Generates & Checks

### 1. `pds-init` (`init`) — Smart Repo Scanner & Generator

Statically scans `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `README.md`, directory layout, UI/styling libraries (`React`, `Next.js`, `Vue`, `Svelte`, `Tailwind CSS`, `shadcn/ui`, `SwiftUI`, etc.), and security-sensitive signals (auth, secrets, DB, outbound HTTP, crypto, shell exec, uploads, payments, webhooks) with concrete file evidence.

```text
pds-init · scanned acme-web
  Stack: TypeScript, Next.js, React · UI: Tailwind CSS, shadcn/ui
  Security signals: auth, secrets, database, network, payments

  create    docs/PRODUCT.md
  create    docs/DESIGN.md
  create    docs/SECURITY.md
  update    CLAUDE.md
  create    AGENTS.md
```

- **Safe & idempotent**: wraps injected links between `<!-- pds-init:start -->` and `<!-- pds-init:end -->`, never clobbering surrounding content. Refuses to rewrite files with malformed markers.
- **Preview & overwrite controls**: `--dry-run`, `--force`, `--yes`, `--cwd <dir>`.
- **Smart fallback**: automatically uses `--yes` defaults in non-TTY terminals so scripts never hang.

### 2. `pds-init check` — Offline PR Compliance Gate (+ Optional `--ai`)

```text
$ pds-init check --staged
 FAIL  pds-init check · staged (--staged)
Files: 1 (+4/-0)  Docs: product, design, security  Rules: 9 structured, 13 directives  Fail on: high

 CRIT  src/bad.tsx:1 [security/builtin-secret-ai-key]
       Possible LLM provider API key detected.
       > const key = "sk-p***QQQQ";
       fix: Move API keys into environment variables or a secret store and rotate this key.

HIGH   src/bad.tsx:4 [security/builtin-xss-dom-sink]
       Potentially unsafe raw HTML sink detected (XSS risk).
       > export const x = <div dangerouslySetInnerHTML={{ __html: key }} />;
       fix: Render plain text/JSX or sanitize HTML through a strict allowlist sanitizer (e.g., DOMPurify).

MED    src/bad.tsx:2 [security/security-no-unsafe-http]
       Use HTTPS instead of plaintext HTTP for external endpoints.
       > const url = "http://insecure.acme.internal/api";
       fix: Update code to satisfy docs/SECURITY.md, or add "// pds-ignore: security-no-unsafe-http" with justification.

MED    src/bad.tsx:3 [design/design-no-inline-alert]
       Avoid browser alert/confirm/prompt dialogs; use the app dialog or toast pattern.
       > alert("danger");
       fix: Update code to satisfy docs/DESIGN.md, or add "// pds-ignore: design-no-inline-alert" with justification.

Summary: 1 critical, 1 high, 2 medium, 0 low (total 4)
```

Secrets are **automatically redacted** in terminal, JSON, and Markdown output so CI logs and PR comments never re-expose leaked credentials.

**Diff modes:**

```bash
pds-init check                        # working tree + staged (falls back to HEAD~1..HEAD)
pds-init check --staged               # staged index only
pds-init check --base origin/main     # merge-base PR diff
pds-init check --range v1.0.0..HEAD   # explicit revision range
pds-init check --format markdown      # GitHub PR comment table (with sticky comment marker)
pds-init check --format json          # machine-readable report (schemaVersion: 1)
pds-init check --fail-on medium       # critical | high (default) | medium | low | none
```

**Built-in offline security rules** catch hardcoded secrets (AWS, GitHub, Anthropic/OpenAI, Stripe live, Slack, Google, private keys, generic secret assignments excluding placeholders), sensitive files (`.env*`, `*.pem`, `*.key`, `id_rsa`, `credentials.json`), `eval`/`new Function`, raw HTML sinks (`dangerouslySetInnerHTML`, `innerHTML`, `v-html`), shell command interpolation, SQL interpolation, disabled TLS verification, wildcard CORS, and explicit auth-bypass flags.

**Optional LLM semantic review (`--ai`):**

```bash
# Anthropic (supports ANTHROPIC_BASE_URL & PDS_AI_MODEL)
ANTHROPIC_API_KEY=... npx pds-init check --base origin/main --ai

# OpenAI or any OpenAI-compatible provider (OpenRouter, DeepSeek, Ollama, vLLM...)
OPENAI_API_KEY=... OPENAI_BASE_URL=https://api.openai.com/v1 npx pds-init check --ai
```

### 3. `pds-init doctor` — Health Score & Drift Detection

```text
pds-init doctor  100/100 (A)
████████████████████████████

  Docs Present       ████████████  30/30  3/3 principle documents present
  Completeness       ████████████  25/25  0 TODO placeholder(s) remaining
  Executable Rules   ████████████  15/15  12 structured rule(s), 14 directive(s)
  Agent Context      ████████████  15/15  2/2 agent file(s) reference all docs
  Freshness & Drift  ████████████  15/15  0 stale doc(s)
```

Use `--min-score 75` in CI to catch missing docs, unfilled `[TODO]` placeholders, unlinked agent files, or git drift (`>45 days` with `>=5` code commits, or `>=20` code commits since last update).

---

## Structured Rules (YAML Frontmatter)

Add machine-checkable rules directly inside `docs/PRODUCT.md`, `docs/DESIGN.md`, or `docs/SECURITY.md` — no extra config file needed:

```yaml
---
principle: design
version: 1
updated: 2026-12-24
disable_builtin_rules: false
ignore_paths:
  - 'tests/fixtures/**'
required_files:
  - 'LICENSE'
protected_paths:
  - path: '**/auth/**'
    severity: high
    message: 'Auth changes require security owner review.'
forbid_deps:
  - name: moment
    severity: medium
    message: 'Use Temporal or date-fns instead of moment.'
forbid_patterns:
  - id: design-no-raw-ansi
    pattern: '\\u001b\[[0-9;]+m'
    message: 'Route ANSI styling through src/colors.ts.'
    severity: medium
    files:
      - 'src/**/*'
      - '!src/colors.ts'
---
```

- Supports negated `!` globs in `files` and `ignore_paths`.
- Suppress an intentional exception inline with `// pds-ignore: <rule-id>` (or `# pds-ignore: ...` / `<!-- pds-ignore: ... -->`) on the same or previous line.
- Markdown prose directives (`NEVER`, `MUST NOT`, `DO NOT`, `MUST`) are automatically extracted as context for `--ai` review and tracked by `doctor`.

---

## GitHub Action (One-Step PR Gate)

This repository ships a reusable composite [`action.yml`](./action.yml) and workflow template [`.github/workflows/pds-check.yml`](./.github/workflows/pds-check.yml):

```yaml
name: PDS Principles Check

on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  pull-requests: write

jobs:
  pds-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: melody240/pds-init@v0.1.0
        with:
          fail-on: high
          comment-pr: 'true'
          # ai: 'true' # optional: also pass OPENAI_API_KEY or ANTHROPIC_API_KEY via env
```

---

## AI Agent Compatibility

| Agent / Tool | Context File Auto-Linked | Reusable Skill | Offline Check |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `CLAUDE.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Codex** | `AGENTS.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Cursor** | `.cursorrules` (when present) | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Antigravity** | `AGENTS.md` / `CLAUDE.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |

---

## Local Development

```bash
npm install
npm run typecheck
npm run build
npm test
node dist/cli.js doctor
```

## License

[MIT](./LICENSE)
