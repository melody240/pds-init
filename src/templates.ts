import fs from 'node:fs';
import path from 'node:path';
import {
  PRINCIPLE_FILES,
  PRINCIPLE_ORDER,
  type FileActionResult,
  type InitAnswers,
  type PrincipleKind,
  type RepoScan,
} from './types.js';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function yamlSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function stackLine(scan: RepoScan): string {
  const parts: string[] = [];
  if (scan.languages.length > 0) parts.push(scan.languages.slice(0, 3).join(', '));
  if (scan.frameworks.length > 0) parts.push(scan.frameworks.slice(0, 4).join(', '));
  if (scan.packageManager) parts.push(`pkg:${scan.packageManager}`);
  return parts.length > 0 ? parts.join(' · ') : 'Unknown stack';
}

function directoryBulletList(scan: RepoScan): string {
  const top = scan.directories.filter((d) => !d.includes('/')).slice(0, 10);
  if (top.length === 0) return '- (flat repository layout)';
  return top.map((d) => `- \`${d}/\``).join('\n');
}

function buildProductDoc(scan: RepoScan, answers: InitAnswers, date: string): string {
  const summary =
    answers.projectGoal?.trim() ||
    scan.description ||
    '[TODO: Describe in 1-2 sentences what this product does and why it exists.]';
  const targetUser =
    answers.targetUser?.trim() ||
    '[TODO: Who is the primary user? What job are they trying to finish quickly?]';
  const nonGoals =
    answers.nonGoals?.trim() ||
    '[TODO: List 2-3 explicit non-goals so humans and AI agents do not gold-plate scope.]';

  const requiredFiles: string[] = [];
  if (scan.manifests.includes('package.json')) requiredFiles.push('package.json');
  else if (scan.manifests.includes('pyproject.toml')) requiredFiles.push('pyproject.toml');
  else if (scan.manifests.includes('Cargo.toml')) requiredFiles.push('Cargo.toml');
  else if (scan.manifests.includes('go.mod')) requiredFiles.push('go.mod');
  if (fs.existsSync(path.join(scan.rootDir, 'README.md'))) requiredFiles.push('README.md');

  const requiredSection =
    requiredFiles.length > 0
      ? ['required_files:', ...requiredFiles.map((f) => `  - ${yamlSingleQuote(f)}`)].join('\n')
      : 'required_files: []';

  const testNote = scan.hasTests
    ? '- Existing test setup detected — every behavior change must ship with updated or added tests.'
    : '- [TODO: Define the minimum verification bar before merging behavior changes.]';

  return `---
principle: product
version: 1
updated: ${date}
${requiredSection}
protected_paths: []
forbid_deps: []
---

# PRODUCT.md — ${scan.name}

> Product principles for **${scan.name}** (${stackLine(scan)}).
> Read this before adding features, changing APIs, or scoping refactors.

## Mission

${summary}

## Target Users

${targetUser}

## Core Workflows

- [TODO: Primary workflow #1 — entry point, expected outcome, latency/reliability bar.]
- [TODO: Primary workflow #2 — secondary path users rely on weekly.]
${testNote}

## Explicit Non-Goals (Out of Scope)

${nonGoals}

## Repository Map

${directoryBulletList(scan)}

## Product Rules (For Humans & AI Agents)

- **MUST** solve the stated problem with the smallest surface area that fits existing conventions.
- **MUST** preserve backwards compatibility for public APIs, CLI flags, and documented configs unless explicitly breaking them.
- **NEVER** add unrequested features, abstractions, or configuration flags driven by hypothetical future requirements.
- **DO NOT** silently change user-facing defaults without updating docs and changelog notes.
`;
}

function buildDesignDoc(scan: RepoScan, answers: InitAnswers, date: string): string {
  const aesthetic =
    answers.designAesthetic?.trim() ||
    (scan.hasUI
      ? '[TODO: Define visual direction, typography, spacing scale, color tokens, and tone of voice.]'
      : '[TODO: Define CLI/API ergonomics — naming conventions, output clarity, exit codes, and error tone.]');

  const antiPatterns =
    answers.designAntiPatterns?.trim() ||
    (scan.hasUI
      ? '[TODO: List forbidden UI patterns (e.g., raw unstyled hex colors, nested cards, jarring animations, unlabelled icons).]'
      : '[TODO: List forbidden UX/DX patterns (e.g., silent failures, cryptic stack traces, inconsistent flags, noisy stdout).]');

  const uiLine =
    scan.uiStack.length > 0
      ? scan.uiStack.join(', ')
      : scan.hasUI
        ? 'Frontend / UI files detected'
        : 'Headless / CLI / API (no UI library detected)';

  const isWebUI = scan.hasUI && !scan.uiStack.includes('SwiftUI');
  const forbidPatternsBlock = isWebUI
    ? `forbid_patterns:
  - id: design-no-inline-alert
    pattern: '\\b(window\\.)?(alert|confirm|prompt)\\s*\\('
    message: 'Avoid browser alert/confirm/prompt dialogs; use the app dialog or toast pattern.'
    severity: medium
    files:
      - '**/*.ts'
      - '**/*.tsx'
      - '**/*.js'
      - '**/*.jsx'
      - '**/*.vue'
      - '**/*.svelte'
  - id: design-no-important
    pattern: '!important'
    message: 'Avoid !important overrides; fix specificity using design tokens or component layers.'
    severity: low
    files:
      - '**/*.css'
      - '**/*.scss'`
    : `forbid_patterns:
  - id: design-no-todo-console
    pattern: 'console\\.log\\(\\s*[''"]DEBUG'
    message: 'Remove leftover DEBUG console logs before merging.'
    severity: low
    files:
      - 'src/**/*'`;

  const stackGuidance = scan.hasUI
    ? `## UI & Component Stack

- Detected stack: ${uiLine}
- Prefer existing components and design tokens over introducing parallel styling systems.
- Keep layouts responsive across mobile and desktop viewports with keyboard accessibility and clear focus states.
- Provide intentional loading, empty, and error states for every interactive view.`
    : `## Developer Experience & Interface Ergonomics

- Surface: ${uiLine}
- Every error message should state *what* happened and *how* to fix it in one concise line.
- Keep machine-readable output (\`--format json\`) clean on stdout with no ANSI codes or banner noise.
- Respect \`NO_COLOR\` and non-TTY streams automatically.`;

  return `---
principle: design
version: 1
updated: ${date}
${forbidPatternsBlock}
protected_paths: []
---

# DESIGN.md — ${scan.name}

> Design & ergonomics principles for **${scan.name}**.
> Ensures humans and AI agents produce output that feels cohesive and intentional.

## Aesthetic & Voice

${aesthetic}

${stackGuidance}

## Forbidden Anti-Patterns

${antiPatterns}

## Design Rules (For Humans & AI Agents)

- **MUST** reuse established patterns, tokens, and naming before inventing a new variant.
- **MUST** verify visual/layout or terminal-output readability when touching user-facing flows.
- **NEVER** ship placeholder copy, broken contrast, ambiguous labels, or half-wired states.
- **DO NOT** introduce a second styling library, icon pack, or CLI output convention without explicit approval.
`;
}

function buildSecurityDoc(scan: RepoScan, answers: InitAnswers, date: string): string {
  const detectedSignals = Object.values(scan.securitySignals).filter((s) => s.detected);
  const signalLines =
    detectedSignals.length > 0
      ? detectedSignals
          .map((s) => `- **${s.label}** — evidence: ${s.evidence.map((e) => `\`${e}\``).join(', ')}`)
          .join('\n')
      : '- No high-risk signals auto-detected yet. Re-scan after adding auth, DB, network, or exec code.';

  const boundaries =
    answers.securityBoundaries?.trim() ||
    '[TODO: Define trust boundaries — what inputs are untrusted, what assets are sensitive, and who is authorized to touch them.]';

  const outOfScope =
    answers.securityOutOfScope?.trim() ||
    '[TODO: Explicitly state non-threats so AI agents do NOT add bloated defensive boilerplate for impossible risks (e.g., local-only CLI with no multi-tenant server).]';

  const extraProtected: string[] = ['.env', '.env.*', '*.pem', '*.key'];
  if (scan.securitySignals.auth.detected) {
    extraProtected.push('**/auth/**');
  }
  if (scan.securitySignals.payments.detected || scan.securitySignals.webhooks.detected) {
    extraProtected.push('**/webhook*', '**/billing*');
  }
  const uniqueProtected = [...new Set(extraProtected)];

  // pds-ignore: builtin-xss-dom-sink (documentation prose inside generated SECURITY.md template)
  const sinkRedLine = '- **NEVER** pass untrusted input into `eval`, `new Function`, shell strings (`exec`/`execSync`), raw SQL interpolation, or `dangerouslySetInnerHTML`.';

  return `---
principle: security
version: 1
updated: ${date}
disable_builtin_rules: false
protected_paths:
${uniqueProtected.map((p) => `  - path: ${yamlSingleQuote(p)}`).join('\n')}
forbid_patterns:
  - id: security-no-unsafe-http
    pattern: 'http://(?!localhost\\b|127\\.0\\.0\\.1\\b|0\\.0\\.0\\.0\\b|example\\.com\\b)[a-z0-9]'
    message: 'Use HTTPS instead of plaintext HTTP for external endpoints.'
    severity: medium
    files:
      - 'src/**/*'
      - 'app/**/*'
      - 'lib/**/*'
forbid_deps: []
---

# SECURITY.md — ${scan.name}

> Threat model and security boundaries for **${scan.name}**.
> Why this file matters: without an explicit threat model, AI agents assume worst-case scenarios and generate bloated defensive code — or worse, miss the threats that actually matter.

## Detected Attack Surface

${signalLines}

## Trust Boundaries & Real Threats

${boundaries}

## Explicit Non-Threats (Do Not Over-Engineer)

${outOfScope}

## Security Red Lines (For Humans & AI Agents)

- **NEVER** commit secrets, API keys, private keys, or live \`.env\` files to the repository.
${sinkRedLine}
- **MUST** validate external inputs at system boundaries (CLI args, HTTP bodies, webhooks, env vars, file paths).
- **MUST** verify authentication and authorization server-side; **DO NOT** weaken TLS verification or ship wildcard CORS (\`*\`) with credentials.
- **MUST** keep dependencies minimal and prefer standard library primitives when practical.

## Reporting Vulnerabilities

- [TODO: Add a security contact email or link to GitHub Private Vulnerability Reporting.]
`;
}

export function generatePrincipleDocs(
  scan: RepoScan,
  answers: InitAnswers = {},
  date = todayIso(),
): Record<PrincipleKind, string> {
  return {
    product: buildProductDoc(scan, answers, date),
    design: buildDesignDoc(scan, answers, date),
    security: buildSecurityDoc(scan, answers, date),
  };
}

export interface WriteDocsOptions {
  rootDir: string;
  docs: Record<PrincipleKind, string>;
  force?: boolean;
  dryRun?: boolean;
}

export function writePrincipleDocs(options: WriteDocsOptions): FileActionResult[] {
  const absRoot = path.resolve(options.rootDir);
  const results: FileActionResult[] = [];

  for (const kind of PRINCIPLE_ORDER) {
    const relPath = PRINCIPLE_FILES[kind];
    const absPath = path.join(absRoot, relPath);
    const exists = fs.existsSync(absPath);
    const content = options.docs[kind];

    if (exists && !options.force) {
      results.push({
        path: relPath,
        action: 'skipped',
        reason: 'Already exists (use --force to overwrite)',
      });
      continue;
    }

    if (!options.dryRun) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, 'utf8');
    }

    results.push({
      path: relPath,
      action: exists ? 'overwritten' : 'created',
      content,
    });
  }

  return results;
}
