# pds-init

**面向人类团队与 AI Coding Agent 的「三大原则文档」（`PRODUCT.md` / `DESIGN.md` / `SECURITY.md`）生成器与 PR 合规检查器 —— 零运行时依赖，无需 API Key 即可开箱运行。**

[English](./README.md) · [简体中文](./README.zh-CN.md)

![Node >= 20](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![Zero Runtime Deps](https://img.shields.io/badge/dependencies-0-brightgreen)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

---

## 为什么需要 `PRODUCT.md`、`DESIGN.md`、`SECURITY.md`？

Claude Code 作者 **Boris Cherny** 在分享他的 AI 编程最佳实践时指出：AI Coding Agent 写代码非常快，但如果仓库里没有显式的原则边界，它会默认按自己的假设自由发挥：

- 缺少 **`docs/PRODUCT.md`**：AI 会猜测产品逻辑、盲目扩范围、添加没人要求的抽象和配置。
- 缺少 **`docs/DESIGN.md`**：生成的界面与 CLI 输出风格割裂，偏离既有设计 token 和交互规范。
- 缺少 **`docs/SECURITY.md`**：AI 会按最坏假设行事，写出**过度保守、臃肿冗余的防御代码**——同时反而漏掉团队真正关心的信任边界与红线。

**`pds-init`** 把这套理念落地成 30 秒即可跑通的工程闭环：

1. **`pds-init`**：离线静态扫描仓库，生成量身定制的三份原则文档，并幂等注入到 `CLAUDE.md`、`AGENTS.md`、`.cursorrules`。
2. **`pds-init check`**：对 `git diff` 执行离线确定性规则检查 + 内置安全红线扫描（可选 `--ai` 深度语义审查）。
3. **`pds-init doctor`**：从 0–100 量化文档齐全度、占位符完成度、可执行规则、Agent 引用与代码漂移情况。

---

## 30 秒快速上手

```bash
# 1. 扫描仓库并生成三份原则文档 + 自动关联 Agent 上下文文件
npx pds-init --yes            # 或直接运行 `npx pds-init` 进入 4 题简洁交互向导

# 2. 查看原则文档健康度评分与漂移体检（0-100）
npx pds-init doctor

# 3. 对当前 git diff 运行原则合规检查
npx pds-init check
```

免安装即用，无需额外配置文件，**零运行时依赖**。支持 Node.js >= 20，覆盖 TypeScript/JavaScript、Python、Rust、Go 等常见技术栈。

---

## 核心功能

### 1. `pds-init`（或 `pds-init init`）—— 智能扫描与生成器

自动识别 `package.json`、`pyproject.toml`、`Cargo.toml`、`go.mod`、`README.md`、目录结构、UI/组件/样式栈（React / Next.js / Vue / Svelte / Tailwind CSS / shadcn/ui / SwiftUI 等）以及安全敏感信号（鉴权、密钥、数据库、网络请求、加密、命令执行、文件上传、支付、Webhook）并附上具体文件证据。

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

- **幂等安全注入**：使用 `<!-- pds-init:start --> ... <!-- pds-init:end -->` 标记块更新，绝不破坏已有内容；若检测到残缺或倒置标记，会拒绝覆盖并给出提示。
- **预览与覆盖**：支持 `--dry-run` 预览、`--force` 覆盖、`--yes` 非交互、`--cwd <dir>` 指定仓库。
- **CI 友好**：非 TTY 环境下自动回退到 `--yes` 默认值，不会卡死等待输入。

### 2. `pds-init check` —— PR / Git Diff 合规检查器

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

命中密钥时，终端、JSON 与 PR Markdown 报告都会**自动脱敏**（如 `sk-p***QQQQ`），防止在 CI 日志或 PR 评论区二次泄露。

**常用命令：**

```bash
pds-init check                        # 工作区 + 暂存区（无改动时自动回退至 HEAD~1..HEAD）
pds-init check --staged               # 仅检查暂存区
pds-init check --base origin/main     # 对比 PR 目标分支 merge-base
pds-init check --range v1.0.0..HEAD   # 指定 commit 范围
pds-init check --format markdown      # 输出可直接贴进 GitHub PR 评论区的 Markdown 表格
pds-init check --format json          # 机器可读 JSON（schemaVersion: 1）
pds-init check --fail-on medium       # critical | high（默认）| medium | low | none
```

**可选 `--ai` 深度语义审查：**

```bash
# Anthropic（支持自定义 ANTHROPIC_BASE_URL 与 PDS_AI_MODEL）
ANTHROPIC_API_KEY=... npx pds-init check --base origin/main --ai

# OpenAI 或任意 OpenAI 兼容接口（OpenRouter、DeepSeek、Ollama、vLLM 等）
OPENAI_API_KEY=... OPENAI_BASE_URL=https://api.openai.com/v1 npx pds-init check --ai
```

### 3. `pds-init doctor` —— 健康度评分与漂移体检

```text
pds-init doctor  100/100 (A)
████████████████████████████

  Docs Present       ████████████  30/30  3/3 principle documents present
  Completeness       ████████████  25/25  0 TODO placeholder(s) remaining
  Executable Rules   ████████████  15/15  12 structured rule(s), 14 directive(s)
  Agent Context      ████████████  15/15  2/2 agent file(s) reference all docs
  Freshness & Drift  ████████████  15/15  0 stale doc(s)
```

可在 CI 中加上 `--min-score 75` 作为门禁：自动发现缺失文档、未填完的 `[TODO]` 占位符、未关联的 Agent 文件，以及代码更新远超文档维护时间的漂移风险。

---

## YAML Frontmatter 结构化规则

无需额外配置文件，直接在三份原则文档头部声明可执行规则：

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
    message: '鉴权变更需安全负责人评审。'
forbid_deps:
  - name: moment
    severity: medium
    message: '请使用 Temporal 或 date-fns 替代 moment。'
forbid_patterns:
  - id: design-no-raw-ansi
    pattern: '\\u001b\[[0-9;]+m'
    message: '请统一通过 src/colors.ts 输出 ANSI 样式。'
    severity: medium
    files:
      - 'src/**/*'
      - '!src/colors.ts'
---
```

- `files` 与 `ignore_paths` 支持 `!` 取反 glob。
- 对合理例外可在同行或上一行添加 `// pds-ignore: <rule-id>`（也支持 `#` / `<!-- -->`）。
- 正文中的 `NEVER`、`MUST NOT`、`DO NOT`、`MUST` 条目会自动提取供 `--ai` 语义评审和 `doctor` 统计。

---

## GitHub Action 一行接入

仓库内置可复用 [`action.yml`](./action.yml) 与工作流模板 [`.github/workflows/pds-check.yml`](./.github/workflows/pds-check.yml)：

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
          # ai: 'true' # 可选：配合 OPENAI_API_KEY 或 ANTHROPIC_API_KEY 使用
```

---

## Agent 生态兼容性矩阵

| Agent / 工具 | 自动注入上下文文件 | 内置可复用 Skill | 离线合规检查 |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `CLAUDE.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Codex** | `AGENTS.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Cursor** | `.cursorrules`（若已存在） | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |
| **Antigravity** | `AGENTS.md` / `CLAUDE.md` | [`skills/pds-principles/SKILL.md`](./skills/pds-principles/SKILL.md) | `npx pds-init check` |

---

## 本地开发

```bash
npm install
npm run typecheck
npm run build
npm test
node dist/cli.js doctor
```

## 开源协议

[MIT](./LICENSE)
