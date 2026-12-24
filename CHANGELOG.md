# Changelog

All notable changes to **`pds-init`** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-24

### Added

- **`pds-init` / `pds-init init`**:
  - Offline static repository scanner for `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, and `README.md`.
  - Automatic detection of languages, frameworks, UI/component/styling stacks, and 9 security-sensitive signal categories with concrete file evidence.
  - Tailored `docs/PRODUCT.md`, `docs/DESIGN.md`, and `docs/SECURITY.md` generation with executable YAML frontmatter rules.
  - 4-question interactive terminal wizard plus `--yes` non-interactive mode (with automatic non-TTY fallback), `--force`, `--dry-run`, and `--cwd`.
  - Safe, idempotent `<!-- pds-init:start --> ... <!-- pds-init:end -->` context block injection into `CLAUDE.md`, `AGENTS.md`, and `.cursorrules`.
- **`pds-init check`**:
  - Unified git diff parser supporting working tree/staged default (with `HEAD~1..HEAD` fallback), `--staged`, `--base <branch>`, and `--range <a..b>`.
  - Offline deterministic rule engine enforcing built-in security rules (secrets with automatic snippet redaction, sensitive `.env`/key files, `eval`/`new Function`, XSS DOM sinks, command injection, SQL interpolation, disabled TLS, wildcard CORS, auth-bypass flags) and custom frontmatter rules (`forbid_patterns` with `!` negated globs, `protected_paths`, `required_files`, `forbid_deps`, `ignore_paths`, `disable_builtin_rules`, inline `pds-ignore`).
  - Optional `--ai` LLM semantic review supporting `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` (plus custom `ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`, `PDS_AI_MODEL`, `PDS_AI_PROVIDER`).
  - Colored terminal (`text`), machine-readable `json` (`schemaVersion: 1`), and sticky-comment-ready GitHub PR `markdown` formatters.
- **`pds-init doctor`**:
  - 0–100 health score (`A`–`F`) across document presence, placeholder completeness (including CJK word counting), executable rules, agent context wiring, and git commit/time drift.
- **Ecosystem integrations**:
  - Reusable composite GitHub Action (`action.yml`) and workflow template (`.github/workflows/pds-check.yml`).
  - Reusable Agent Skill (`skills/pds-principles/SKILL.md`) for Claude Code, Codex, Cursor, and Antigravity.
  - Bilingual English (`README.md`) and Simplified Chinese (`README.zh-CN.md`) documentation.
