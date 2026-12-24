---
principle: design
version: 1
updated: 2026-12-24
forbid_patterns:
  - id: design-no-debug-console
    pattern: 'console\.log\(\s*[''"]DEBUG'
    message: 'Remove leftover DEBUG console logs before committing.'
    severity: low
    files:
      - 'src/**/*'
  - id: design-no-raw-ansi-escape
    pattern: '\\u001b\[[0-9;]+m'
    message: 'Route ANSI formatting through src/colors.ts so NO_COLOR and non-TTY output stay clean.'
    severity: medium
    files:
      - 'src/**/*'
      - '!src/colors.ts'
protected_paths: []
---

# DESIGN.md — pds-init

> CLI & documentation ergonomics principles for **pds-init**.
> Keep every terminal line, JSON payload, and PR comment calm, legible, and immediately actionable.

## Aesthetic & Voice

Quiet, high-signal developer tooling inspired by well-crafted Unix CLIs. Output should read clearly in 5 seconds, state *what* happened and *how* to fix it, and avoid decorative ASCII art or wall-of-text banners.

## Interface & Output Standards

- **Terminal (`--format text`)**: Respect `NO_COLOR`, `FORCE_COLOR`, and `process.stdout.isTTY` via `src/colors.ts`. Align columns cleanly, keep severities distinct (`CRIT`, `HIGH`, `MED`, `LOW`), and end with a compact summary line.
- **JSON (`--format json`)**: Emit pure valid JSON on stdout with no banners, progress spinners, or ANSI sequences; include `schemaVersion: 1`.
- **Markdown (`--format markdown`)**: Include `<!-- pds-init-report -->` for sticky PR comment updates, a summary counts table, finding rows with rule IDs and redacted snippets, and a collapsible `<details>` footer.
- **Errors**: Write errors to stderr with the exact bad flag/value and the valid options or fix command.
- **Documentation**: Maintain parity between English (`README.md`) and Chinese (`README.zh-CN.md`).

## Forbidden Anti-Patterns

- Never hardcode ANSI escape sequences outside `src/colors.ts`.
- Never swallow errors silently or print raw stack traces for expected user/config errors.
- Never hang waiting for stdin in non-TTY environments (auto-fallback to `--yes` with a short note).
- Never duplicate marker blocks inside `CLAUDE.md`, `AGENTS.md`, or `.cursorrules`.

## Design Rules (For Humans & AI Agents)

- **MUST** route all terminal styling through `src/colors.ts`.
- **MUST** keep `pds-init --help` concise, grouped by subcommand, and accurate.
- **MUST** include actionable remediation hints in every finding, warning, and doctor recommendation.
- **NEVER** leak full secret tokens into terminal, JSON, or PR Markdown output — always redact matched secret values.
- **DO NOT** mix human-readable log lines into stdout when `--format json` or `--format markdown` is selected.
