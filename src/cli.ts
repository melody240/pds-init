#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { runAiReview, resolveAiConfig } from './ai.js';
import { runChecks } from './checker.js';
import { createColors } from './colors.js';
import { getGitDiff } from './diff.js';
import { runDoctor } from './doctor.js';
import {
  formatCheckJson,
  formatCheckMarkdown,
  formatCheckText,
  formatDoctorJson,
  formatDoctorMarkdown,
  formatDoctorText,
} from './formatters.js';
import { injectAgentContextFiles } from './injector.js';
import { promptInitAnswers } from './prompt.js';
import { loadPrincipleDocs } from './rules.js';
import { scanRepository } from './scanner.js';
import { generatePrincipleDocs, writePrincipleDocs } from './templates.js';
import type { FailOnLevel, OutputFormat } from './types.js';

function readPackageVersion(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(dir, '../package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const HELP_TEXT = `pds-init — Bootstrap and enforce PRODUCT.md, DESIGN.md, and SECURITY.md

Usage:
  pds-init [init] [options]       Scan repo and generate principle docs + agent links
  pds-init check [options]        Check git diff against principle docs and security rules
  pds-init doctor [options]       Score doc health (0-100) and detect drift

Init options:
  -y, --yes                       Non-interactive mode (use scanned defaults & TODOs)
  -f, --force                     Overwrite existing docs/{PRODUCT,DESIGN,SECURITY}.md
      --dry-run                   Preview files that would be created/updated
      --cwd <dir>                 Target repository directory (default: current dir)

Check options:
      --staged                    Check staged changes only (git diff --cached)
      --base <branch>             Compare current HEAD against merge-base of <branch>
      --range <a..b>              Check an explicit git revision range
      --format <text|json|markdown>
                                  Output format (default: text)
      --fail-on <critical|high|medium|low|none>
                                  Exit 1 if any finding meets threshold (default: high)
      --ai                        Enable LLM semantic review (OPENAI_API_KEY or ANTHROPIC_API_KEY)
      --cwd <dir>                 Target repository directory (default: current dir)

Doctor options:
      --format <text|json|markdown>
                                  Output format (default: text)
      --min-score <0-100>         Exit 1 if health score is below threshold
      --cwd <dir>                 Target repository directory (default: current dir)

General:
  -h, --help                      Show this help message
  -v, --version                   Print version

Examples:
  npx pds-init --yes
  npx pds-init check --base origin/main --format markdown
  npx pds-init check --staged --ai
  npx pds-init doctor --min-score 70
`;

function parseFormat(value: string | undefined): OutputFormat {
  if (!value || value === 'text') return 'text';
  if (value === 'json' || value === 'markdown') return value;
  throw new Error(`Invalid --format "${value}". Expected one of: text, json, markdown.`);
}

function parseFailOn(value: string | undefined): FailOnLevel {
  if (!value || value === 'high') return 'high';
  if (value === 'critical' || value === 'medium' || value === 'low' || value === 'none') {
    return value;
  }
  throw new Error(
    `Invalid --fail-on "${value}". Expected one of: critical, high, medium, low, none.`,
  );
}

async function cmdInit(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      yes: { type: 'boolean', short: 'y', default: false },
      force: { type: 'boolean', short: 'f', default: false },
      'dry-run': { type: 'boolean', default: false },
      cwd: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  const c = createColors();
  const rootDir = path.resolve(values.cwd ?? process.cwd());
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    console.error(`${c.red('Error:')} Directory does not exist: ${rootDir}`);
    return 2;
  }

  const scan = scanRepository(rootDir);
  const stackParts = [...scan.languages.slice(0, 2), ...scan.frameworks.slice(0, 3)];
  const detectedSignals = Object.values(scan.securitySignals)
    .filter((s) => s.detected)
    .map((s) => s.key);

  console.log(`${c.bold('pds-init')} ${c.dim('· scanned')} ${c.cyan(scan.name)}`);
  console.log(
    `  ${c.dim('Stack:')} ${stackParts.length > 0 ? stackParts.join(', ') : 'unknown'}${scan.uiStack.length > 0 ? ` · UI: ${scan.uiStack.join(', ')}` : ''}`,
  );
  console.log(
    `  ${c.dim('Security signals:')} ${detectedSignals.length > 0 ? detectedSignals.join(', ') : 'none auto-detected'}`,
  );

  let answers = {};
  if (!values.yes) {
    if (process.stdin.isTTY && process.stdout.isTTY) {
      answers = await promptInitAnswers(scan, c);
    } else {
      console.log(
        c.dim('  (non-interactive terminal detected — using --yes defaults)\n'),
      );
    }
  } else {
    console.log('');
  }

  const docs = generatePrincipleDocs(scan, answers);
  const docResults = writePrincipleDocs({
    rootDir,
    docs,
    force: values.force,
    dryRun: values['dry-run'],
  });
  const agentResults = injectAgentContextFiles({
    rootDir,
    dryRun: values['dry-run'],
  });

  const prefix = values['dry-run'] ? c.yellow('[dry-run] ') : '';
  const allResults = [...docResults, ...agentResults];

  for (const res of allResults) {
    if (res.action === 'created') {
      console.log(`  ${prefix}${c.green('create')}    ${res.path}`);
    } else if (res.action === 'overwritten') {
      console.log(`  ${prefix}${c.yellow('overwrite')} ${res.path}`);
    } else if (res.action === 'updated') {
      console.log(`  ${prefix}${c.cyan('update')}    ${res.path}`);
    } else if (res.action === 'skipped') {
      console.log(`  ${prefix}${c.dim('skip')}      ${res.path} ${c.dim(`(${res.reason ?? 'unchanged'})`)}`);
    } else {
      console.error(`  ${prefix}${c.red('error')}     ${res.path} ${c.red(res.reason ?? '')}`);
    }
  }

  const hasError = allResults.some((r) => r.action === 'error');
  if (values['dry-run']) {
    console.log(`\n${c.dim('Dry run complete — no files were written.')}`);
  } else if (!hasError) {
    console.log(
      `\n${c.green('✓')} Done! Next steps:\n` +
        `  1. Fill in the ${c.bold('[TODO]')} sections in docs/PRODUCT.md, docs/DESIGN.md, and docs/SECURITY.md.\n` +
        `  2. Run ${c.cyan('npx pds-init doctor')} to check readiness and ${c.cyan('npx pds-init check')} before opening a PR.`,
    );
  }

  return hasError ? 1 : 0;
}

async function cmdCheck(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      staged: { type: 'boolean', default: false },
      base: { type: 'string' },
      range: { type: 'string' },
      format: { type: 'string', default: 'text' },
      'fail-on': { type: 'string', default: 'high' },
      ai: { type: 'boolean', default: false },
      cwd: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  const format = parseFormat(values.format);
  const failOn = parseFailOn(values['fail-on']);
  const rootDir = path.resolve(values.cwd ?? process.cwd());

  const docs = loadPrincipleDocs(rootDir);
  const diff = getGitDiff({
    rootDir,
    staged: values.staged,
    base: values.base,
    range: values.range,
  });

  let aiReview;
  let aiFindings;
  if (values.ai) {
    const config = resolveAiConfig(process.env);
    if (!config) {
      throw new Error(
        '--ai requires ANTHROPIC_API_KEY or OPENAI_API_KEY in the environment (optional: ANTHROPIC_BASE_URL, OPENAI_BASE_URL, PDS_AI_MODEL, PDS_AI_PROVIDER).',
      );
    }
    const aiOut = await runAiReview(docs, diff, config);
    aiReview = aiOut.review;
    aiFindings = aiOut.findings;
  }

  const report = runChecks({
    rootDir,
    docs,
    diff,
    failOn,
    aiReview,
    aiFindings,
  });

  if (format === 'json') {
    console.log(formatCheckJson(report));
  } else if (format === 'markdown') {
    console.log(formatCheckMarkdown(report));
  } else {
    console.log(formatCheckText(report));
  }

  return report.ok ? 0 : 1;
}

async function cmdDoctor(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      format: { type: 'string', default: 'text' },
      'min-score': { type: 'string' },
      cwd: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  const format = parseFormat(values.format);
  const rootDir = path.resolve(values.cwd ?? process.cwd());
  const minScore = values['min-score'] !== undefined ? Number(values['min-score']) : 0;
  if (Number.isNaN(minScore) || minScore < 0 || minScore > 100) {
    throw new Error(`Invalid --min-score "${values['min-score']}". Expected a number from 0 to 100.`);
  }

  const report = runDoctor(rootDir);

  if (format === 'json') {
    console.log(formatDoctorJson(report));
  } else if (format === 'markdown') {
    console.log(formatDoctorMarkdown(report));
  } else {
    console.log(formatDoctorText(report));
  }

  return report.score < minScore ? 1 : 0;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const first = argv[0];

  if (first === '-v' || first === '--version') {
    console.log(readPackageVersion());
    return;
  }

  if (first === '-h' || first === '--help') {
    console.log(HELP_TEXT);
    return;
  }

  try {
    let code = 0;
    if (first === 'init') {
      code = await cmdInit(argv.slice(1));
    } else if (first === 'check') {
      code = await cmdCheck(argv.slice(1));
    } else if (first === 'doctor') {
      code = await cmdDoctor(argv.slice(1));
    } else if (first && !first.startsWith('-')) {
      const c = createColors(process.stderr.isTTY);
      console.error(`${c.red('Unknown command:')} ${first}\nRun \`pds-init --help\` for usage.`);
      process.exitCode = 2;
      return;
    } else {
      code = await cmdInit(argv);
    }
    process.exitCode = code;
  } catch (err) {
    const c = createColors(process.stderr.isTTY);
    console.error(`${c.red('Error:')} ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
}

void main();
