---
principle: security
version: 1
updated: 2026-12-24
disable_builtin_rules: false
ignore_paths:
  # These two test suites contain intentional synthetic diff fixtures to verify rule detection.
  - 'tests/checker-diff.test.ts'
  - 'tests/cli.e2e.test.ts'
protected_paths:
  - path: '.env'
  - path: '.env.*'
  - path: '*.pem'
  - path: '*.key'
  - path: 'action.yml'
    severity: medium
    message: 'action.yml runs inside user CI workflows — verify permissions and shell quoting.'
  - path: '.github/workflows/**'
    severity: medium
    message: 'Workflow change detected — verify least-privilege permissions and action versions.'
forbid_patterns:
  - id: security-no-unsafe-http
    pattern: 'http://(?!localhost\b|127\.0\.0\.1\b|0\.0\.0\.0\b|example\.com\b)[a-z0-9]'
    message: 'Use HTTPS instead of plaintext HTTP for external endpoints.'
    severity: medium
    files:
      - 'src/**/*'
  - id: security-no-shell-exec
    pattern: '\b(?:exec|execSync)\s*\('
    message: 'Use execFileSync with an argument array instead of shell-invoking exec/execSync.'
    severity: high
    files:
      - 'src/**/*'
forbid_deps: []
---

# SECURITY.md — pds-init

> Threat model and security boundaries for **pds-init**.
> Why this file matters: explicitly documenting both real threats and non-threats prevents AI agents from generating bloated defensive boilerplate while focusing rigor where it actually counts.

## Attack Surface

- **Git invocation (`src/scanner.ts`, `src/diff.ts`, `src/doctor.ts`)**: Runs `git` read-only subcommands via `execFileSync` with argument arrays (never a shell).
- **Untrusted repository inputs (`src/rules.ts`, `src/checker.ts`, `src/scanner.ts`)**: Parses user-provided manifests, YAML frontmatter, regex rules, and unified diffs.
- **Filesystem writes (`src/templates.ts`, `src/injector.ts`)**: Writes `docs/{PRODUCT,DESIGN,SECURITY}.md` and updates marker blocks in `CLAUDE.md`, `AGENTS.md`, or `.cursorrules`.
- **Optional outbound HTTPS (`src/ai.ts`)**: Only executes when the user passes `--ai` and sets `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` (with optional custom base URLs).
- **PR comment output (`src/formatters.ts`, `action.yml`)**: Formats diff snippets into Markdown posted on pull requests.

## Trust Boundaries & Real Threats

- **Command injection via branch names or file paths**: Always pass `git` args as arrays to `execFileSync` — never concatenate shell strings.
- **Secret re-disclosure**: Never print raw matched secrets into terminal logs, JSON reports, or GitHub PR Markdown comments; redact snippets before formatting.
- **File corruption on injection**: Refuse to rewrite agent context files when `pds-init:start` / `pds-init:end` markers are mismatched or reversed.
- **Silent data exfiltration**: Never perform network calls unless `--ai` is explicitly requested; never log API keys or Authorization headers.
- **Malformed frontmatter / invalid regexes**: Catch invalid user regexes and emit warnings instead of crashing unpredictably.

## Explicit Non-Threats (Do Not Over-Engineer)

- `pds-init` is a **local CLI and CI tool**, not a multi-tenant HTTP server — it has no inbound listening socket, database, session store, payment handler, or webhook endpoint.
- Do **not** add server-side CSRF middleware, rate limiters, RBAC abstractions, or crypto key-management layers.
- The scanner's own regex tables in `src/scanner.ts` and `src/checker.ts` mention tokens like `stripe`, `webhook`, and `SELECT` strictly as static detection patterns; they do not handle real payments, webhooks, or SQL queries.

## Security Red Lines (For Humans & AI Agents)

- **NEVER** commit real API keys, tokens, private keys, or live `.env` files — construct synthetic secret fixtures dynamically in tests.
- **NEVER** use `eval`, `new Function`, `exec`, or `execSync` in `src/`.
- **MUST** validate CLI arguments and reject invalid enum/numeric options with exit code `2`.
- **MUST** redact secret snippets in all output formats.
- **MUST** keep `action.yml` and `.github/workflows/pds-check.yml` free of unquoted untrusted interpolation in `run:` blocks.

## Reporting Vulnerabilities

Please report suspected security issues via GitHub Private Vulnerability Reporting on the repository (or open a confidential security advisory before public disclosure).
