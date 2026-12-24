import fs from 'node:fs';
import path from 'node:path';
import {
  SEVERITY_RANK,
  type AiReviewResult,
  type CheckReport,
  type CheckStats,
  type DiffFile,
  type DiffResult,
  type FailOnLevel,
  type Finding,
  type ParsedPrincipleDoc,
  type PrincipleKind,
  type Severity,
} from './types.js';

export interface CheckOptions {
  rootDir: string;
  docs: ParsedPrincipleDoc[];
  diff: DiffResult;
  failOn?: FailOnLevel;
  aiReview?: AiReviewResult;
  aiFindings?: Finding[];
}

interface BuiltinRule {
  id: string;
  principle: PrincipleKind;
  severity: Severity;
  regex: RegExp;
  message: string;
  suggestion: string;
  codeOnly?: boolean;
  redact?: boolean;
  skipPlaceholders?: boolean;
}

const LOCKFILE_BASENAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'uv.lock',
  'go.sum',
]);

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.swift',
  '.rb',
  '.php',
  '.cs',
  '.vue',
  '.svelte',
  '.astro',
  '.html',
  '.htm',
]);

const PLACEHOLDER_VALUE_RE =
  /(example|sample|dummy|fake|mock|placeholder|changeme|change_me|your[_-]|replace[_-]|test[_-]?key|xxx+|process\.env|os\.environ|os\.getenv|\$\{|<[^>]+>|undefined|null)/i;

const SENSITIVE_FILE_RULES: ReadonlyArray<{
  id: string;
  severity: Severity;
  match: (filePath: string) => boolean;
  message: (filePath: string) => string;
  suggestion: string;
}> = [
  {
    id: 'builtin-sensitive-env-file',
    severity: 'critical',
    match: (p) => {
      const base = path.posix.basename(p);
      if (!base.startsWith('.env')) return false;
      return !/^\.env\.(example|sample|template|dist|schema)$/i.test(base);
    },
    message: (p) => `Sensitive environment file modified or added: ${p}`,
    suggestion: 'Remove the file from git tracking, add it to .gitignore, and rotate any exposed values.',
  },
  {
    id: 'builtin-sensitive-private-key-file',
    severity: 'critical',
    match: (p) => {
      const base = path.posix.basename(p).toLowerCase();
      return (
        /\.(pem|key|p12|pfx|keystore|jks)$/.test(base) ||
        base === 'id_rsa' ||
        base === 'id_ed25519' ||
        base === 'id_dsa' ||
        base === 'credentials.json'
      );
    },
    message: (p) => `Sensitive key or credential artifact touched: ${p}`,
    suggestion: 'Keep private keys and credential files outside version control; load them from a secret manager.',
  },
];

const BUILTIN_RULES: readonly BuiltinRule[] = [
  {
    id: 'builtin-secret-private-key',
    principle: 'security',
    severity: 'critical',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
    message: 'Private key material detected in diff.',
    suggestion: 'Remove the private key immediately, store it in a secret manager, and rotate the keypair.',
    redact: true,
  },
  {
    id: 'builtin-secret-aws-key',
    principle: 'security',
    severity: 'critical',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    message: 'Possible AWS access key ID detected.',
    suggestion: 'Load AWS credentials from IAM roles or environment variables and revoke this key.',
    redact: true,
  },
  {
    id: 'builtin-secret-github-token',
    principle: 'security',
    severity: 'critical',
    regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
    message: 'Possible GitHub personal access token detected.',
    suggestion: 'Remove the token, use GITHUB_TOKEN / secrets, and revoke the leaked token.',
    redact: true,
  },
  {
    id: 'builtin-secret-ai-key',
    principle: 'security',
    severity: 'critical',
    regex: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/,
    message: 'Possible LLM provider API key detected.',
    suggestion: 'Move API keys into environment variables or a secret store and rotate this key.',
    redact: true,
  },
  {
    id: 'builtin-secret-stripe-live',
    principle: 'security',
    severity: 'critical',
    regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/,
    message: 'Possible Stripe live secret key detected.',
    suggestion: 'Remove immediately and roll the live key in the Stripe dashboard.',
    redact: true,
  },
  {
    id: 'builtin-secret-slack-token',
    principle: 'security',
    severity: 'critical',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/,
    message: 'Possible Slack token detected.',
    suggestion: 'Load Slack tokens from environment variables and revoke this token.',
    redact: true,
  },
  {
    id: 'builtin-secret-google-key',
    principle: 'security',
    severity: 'high',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/,
    message: 'Possible Google API key detected.',
    suggestion: 'Restrict the key or move it out of source control into runtime configuration.',
    redact: true,
  },
  {
    id: 'builtin-secret-generic-assignment',
    principle: 'security',
    severity: 'high',
    regex: /(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd|private[_-]?key)\s*[:=]\s*['"]([^'"\s]{12,})['"]/i,
    message: 'Possible hardcoded credential or secret assignment.',
    suggestion: 'Read secrets from environment variables or a secret manager rather than hardcoding literals.',
    redact: true,
    skipPlaceholders: true,
  },
  {
    id: 'builtin-exec-eval',
    principle: 'security',
    severity: 'high',
    regex: /\beval\s*\(|new\s+Function\s*\(/,
    message: 'Dynamic code execution via eval() or new Function().', // pds-ignore: builtin-exec-eval
    suggestion: 'Replace dynamic evaluation with safe parsing (e.g., JSON.parse) or an explicit allowlist.',
    codeOnly: true,
  },
  {
    id: 'builtin-xss-dom-sink',
    principle: 'security',
    severity: 'high',
    regex: /\bdangerouslySetInnerHTML\b|\b(?:innerHTML|outerHTML)\s*=|\bdocument\.write\s*\(|\bv-html\s*=/,
    message: 'Potentially unsafe raw HTML sink detected (XSS risk).',
    suggestion: 'Render plain text/JSX or sanitize HTML through a strict allowlist sanitizer (e.g., DOMPurify).',
    codeOnly: true,
  },
  {
    id: 'builtin-cmd-injection',
    principle: 'security',
    severity: 'high',
    regex: /\b(?:exec|execSync|os\.system|subprocess\.(?:call|run|Popen))\s*\([^)]*(?:\$\{|['"]\s*\+|f['"]|shell\s*=\s*True)/,
    message: 'Potential shell command injection via interpolated or shell-evaluated input.',
    suggestion: 'Use execFile/spawnSync with an explicit argument array and avoid shell=True.',
    codeOnly: true,
  },
  {
    id: 'builtin-sql-interpolation',
    principle: 'security',
    severity: 'high',
    regex: /(?:SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)[\s\S]{0,80}(?:\$\{|['"]\s*\+|\.format\()/i,
    message: 'Possible SQL injection via string interpolation or concatenation.',
    suggestion: 'Use parameterized queries / prepared statements instead of interpolating values.',
    codeOnly: true,
  },
  {
    id: 'builtin-tls-disabled',
    principle: 'security',
    severity: 'high',
    regex: /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0['"]?|verify\s*=\s*False\b/,
    message: 'TLS certificate verification appears to be disabled.',
    suggestion: 'Keep TLS verification enabled; configure custom CA bundles instead of disabling verification.',
    codeOnly: true,
  },
  {
    id: 'builtin-cors-wildcard',
    principle: 'security',
    severity: 'medium',
    regex: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]\*['"]|cors\s*\(\s*\{[^}]*origin\s*:\s*['"]\*['"]/,
    message: 'Wildcard CORS origin (*) detected.',
    suggestion: 'Restrict CORS origins to an explicit allowlist, especially when cookies or credentials are used.',
    codeOnly: true,
  },
  {
    id: 'builtin-auth-bypass',
    principle: 'security',
    severity: 'high',
    regex: /\b(?:skipAuth|bypassAuth|disableAuth|allowAnonymous|ignoreAuth)\s*[:=]\s*true\b/i,
    message: 'Explicit authentication bypass flag set to true.',
    suggestion: 'Verify whether this bypass is intentional and ensure production routes always enforce auth.',
    codeOnly: true,
  },
];

export function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  let regex = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i]!;
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regex += '(?:.*/)?';
          i += 3;
        } else {
          regex += '.*';
          i += 2;
        }
      } else {
        regex += '[^/]*';
        i++;
      }
    } else if (ch === '?') {
      regex += '[^/]';
      i++;
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regex += `\\${ch}`;
      i++;
    } else {
      regex += ch;
      i++;
    }
  }
  regex += '$';
  return new RegExp(regex);
}

export function matchesAnyGlob(filePath: string, globs: string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const positive = globs.filter((g) => !g.startsWith('!'));
  const negative = globs.filter((g) => g.startsWith('!')).map((g) => g.slice(1));

  const matchesSingle = (glob: string): boolean => {
    const re = globToRegExp(glob);
    if (re.test(normalized)) return true;
    // Allow simple basename patterns like "*.env" or ".env*" to match nested paths too.
    return !glob.includes('/') && re.test(path.posix.basename(normalized));
  };

  if (negative.some(matchesSingle)) return false;
  return positive.length === 0 ? true : positive.some(matchesSingle);
}

function redactSnippet(line: string, match: RegExpMatchArray): string {
  const trimmed = line.trim();
  const token = match[1] ?? match[0] ?? '';
  if (token.length < 8) return trimmed.slice(0, 140);
  const masked = `${token.slice(0, 4)}***${token.slice(-4)}`;
  return trimmed.replace(token, masked).slice(0, 140);
}

function isIgnoredByComment(line: string, prevLine: string | undefined, ruleId: string): boolean {
  const check = (text: string): boolean => {
    const m = text.match(/pds-ignore(?:\s*:\s*([A-Za-z0-9_.,\s-]+))?/i);
    if (!m) return false;
    if (!m[1]) return true;
    const ids = m[1].split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    return ids.includes(ruleId) || ids.includes('all');
  };
  return check(line) || (prevLine !== undefined && check(prevLine));
}

function isCodeFile(filePath: string): boolean {
  return CODE_EXTENSIONS.has(path.posix.extname(filePath).toLowerCase());
}

function isCommentOnlyLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('<!--')
  );
}

function isDocOrLockFile(filePath: string): boolean {
  const base = path.posix.basename(filePath);
  if (LOCKFILE_BASENAMES.has(base)) return true;
  return false;
}

function isPrincipleDocPath(filePath: string): boolean {
  return (
    filePath === 'docs/PRODUCT.md' ||
    filePath === 'docs/DESIGN.md' ||
    filePath === 'docs/SECURITY.md'
  );
}

function checkForbiddenDeps(
  file: DiffFile,
  depRules: ReturnType<typeof collectRules>['forbidDeps'],
): Finding[] {
  if (depRules.length === 0) return [];
  const base = path.posix.basename(file.path);
  const isManifest =
    base === 'package.json' ||
    base === 'pyproject.toml' ||
    base === 'requirements.txt' ||
    base === 'Cargo.toml' ||
    base === 'go.mod';
  if (!isManifest) return [];

  const findings: Finding[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type !== 'add') continue;
      for (const rule of depRules) {
        const escaped = rule.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let matched = false;
        if (base === 'package.json') {
          matched = new RegExp(`"${escaped}"\\s*:`).test(line.content);
        } else if (base === 'Cargo.toml' || base === 'pyproject.toml') {
          matched = new RegExp(`(^|[\\s"'])${escaped}([\\s"'=><!~]|$)`).test(line.content);
        } else if (base === 'requirements.txt') {
          matched = new RegExp(`^\\s*${escaped}([\\s=><!~]|$)`, 'i').test(line.content);
        } else if (base === 'go.mod') {
          matched = new RegExp(`\\b${escaped}\\b`).test(line.content);
        }
        if (matched) {
          findings.push({
            id: rule.id,
            severity: rule.severity,
            principle: rule.principle,
            engine: 'rule',
            file: file.path,
            line: line.newLine,
            message: rule.message,
            snippet: line.content.trim().slice(0, 140),
            suggestion: `Remove "${rule.name}" or update ${rule.source} with explicit approval.`,
            source: rule.source,
          });
        }
      }
    }
  }
  return findings;
}

function collectRules(docs: ParsedPrincipleDoc[]) {
  return {
    forbidPatterns: docs.flatMap((d) => d.forbidPatterns),
    protectedPaths: docs.flatMap((d) => d.protectedPaths),
    requiredFiles: docs.flatMap((d) => d.requiredFiles),
    forbidDeps: docs.flatMap((d) => d.forbidDeps),
    ignorePaths: docs.flatMap((d) => d.ignorePaths),
    disableBuiltinRules: docs.some((d) => d.disableBuiltinRules),
    directivesCount: docs.reduce((acc, d) => acc + d.directives.length, 0),
    warnings: docs.flatMap((d) => d.warnings),
  };
}

export function runChecks(options: CheckOptions): CheckReport {
  const { rootDir, docs, diff } = options;
  const failOn: FailOnLevel = options.failOn ?? 'high';
  const rules = collectRules(docs);
  const findings: Finding[] = [];
  const warnings = [...rules.warnings];

  // 1. Required files declared in principle docs.
  for (const req of rules.requiredFiles) {
    const abs = path.join(rootDir, req.path);
    if (!fs.existsSync(abs)) {
      findings.push({
        id: req.id,
        severity: req.severity,
        principle: req.principle,
        engine: 'rule',
        file: req.path,
        message: req.message,
        suggestion: `Restore "${req.path}" or remove it from required_files in ${req.source}.`,
        source: req.source,
      });
    }
  }

  // 2. Per-file and per-added-line checks across the diff.
  for (const file of diff.files) {
    if (rules.ignorePaths.length > 0 && matchesAnyGlob(file.path, rules.ignorePaths)) {
      continue;
    }

    // Protected paths (applies to any change, including deletes/renames).
    for (const prot of rules.protectedPaths) {
      if (matchesAnyGlob(file.path, [prot.path]) || (file.oldPath && matchesAnyGlob(file.oldPath, [prot.path]))) {
        // Avoid self-flagging a doc rule on .env.example.
        if (prot.path === '.env.*' && /^\.env\.(example|sample|template)$/i.test(path.posix.basename(file.path))) {
          continue;
        }
        findings.push({
          id: prot.id,
          severity: prot.severity,
          principle: prot.principle,
          engine: 'rule',
          file: file.path,
          message: prot.message,
          suggestion: `Confirm this change was explicitly reviewed and authorized per ${prot.source}.`,
          source: prot.source,
        });
      }
    }

    // Built-in sensitive file checks.
    if (!rules.disableBuiltinRules) {
      for (const sRule of SENSITIVE_FILE_RULES) {
        if (file.status === 'deleted') continue;
        if (sRule.match(file.path)) {
          // Deduplicate if already caught by identical protected_path warning? Keep both distinct IDs or skip dup.
          findings.push({
            id: sRule.id,
            severity: sRule.severity,
            principle: 'security',
            engine: 'builtin',
            file: file.path,
            message: sRule.message(file.path),
            suggestion: sRule.suggestion,
            source: 'built-in security rules',
          });
        }
      }
    }

    if (file.binary || file.status === 'deleted' || isDocOrLockFile(file.path)) {
      continue;
    }

    // Forbidden dependencies.
    findings.push(...checkForbiddenDeps(file, rules.forbidDeps));

    const codeFile = isCodeFile(file.path);
    const isMarkdownFile = /\.(md|mdx)$/i.test(file.path);
    const skipPrincipleSelfRules = isPrincipleDocPath(file.path);

    for (const hunk of file.hunks) {
      for (let i = 0; i < hunk.lines.length; i++) {
        const line = hunk.lines[i]!;
        if (line.type !== 'add') continue;
        const prevLine = i > 0 ? hunk.lines[i - 1]?.content : undefined;

        // Custom forbid_patterns rules.
        if (!skipPrincipleSelfRules) {
          for (const rule of rules.forbidPatterns) {
            if (rule.files && !matchesAnyGlob(file.path, rule.files)) continue;
            if (isIgnoredByComment(line.content, prevLine, rule.id)) continue;
            const re = new RegExp(rule.pattern, rule.flags ?? '');
            if (re.test(line.content)) {
              findings.push({
                id: rule.id,
                severity: rule.severity,
                principle: rule.principle,
                engine: 'rule',
                file: file.path,
                line: line.newLine,
                message: rule.message,
                snippet: line.content.trim().slice(0, 140),
                suggestion: `Update code to satisfy ${rule.source}, or add "// pds-ignore: ${rule.id}" with justification.`,
                source: rule.source,
              });
            }
          }
        }

        // Built-in security rules.
        if (!rules.disableBuiltinRules) {
          const commentOnly = isCommentOnlyLine(line.content);
          for (const bRule of BUILTIN_RULES) {
            if (bRule.codeOnly && (!codeFile || commentOnly)) continue;
            if (isMarkdownFile && bRule.id === 'builtin-secret-generic-assignment') continue;
            if (isIgnoredByComment(line.content, prevLine, bRule.id)) continue;

            const match = line.content.match(bRule.regex);
            if (!match) continue;
            if (bRule.skipPlaceholders && PLACEHOLDER_VALUE_RE.test(match[1] ?? match[0])) {
              continue;
            }
            findings.push({
              id: bRule.id,
              severity: bRule.severity,
              principle: bRule.principle,
              engine: 'builtin',
              file: file.path,
              line: line.newLine,
              message: bRule.message,
              snippet: bRule.redact ? redactSnippet(line.content, match) : line.content.trim().slice(0, 140),
              suggestion: bRule.suggestion,
              source: 'built-in security rules',
            });
          }
        }
      }
    }
  }

  // 3. Append optional AI semantic review findings.
  if (options.aiFindings && options.aiFindings.length > 0) {
    findings.push(...options.aiFindings);
  }

  // Deduplicate identical findings on the same file/line/id.
  const seen = new Set<string>();
  const deduped: Finding[] = [];
  for (const f of findings) {
    const key = `${f.id}|${f.file}|${f.line ?? ''}|${f.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(f);
    }
  }

  // Sort by severity desc, then file asc, then line asc.
  deduped.sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      a.file.localeCompare(b.file) ||
      (a.line ?? 0) - (b.line ?? 0),
  );

  const stats: CheckStats = {
    filesChanged: diff.files.length,
    additions: diff.totalAdditions,
    deletions: diff.totalDeletions,
    total: deduped.length,
    critical: deduped.filter((f) => f.severity === 'critical').length,
    high: deduped.filter((f) => f.severity === 'high').length,
    medium: deduped.filter((f) => f.severity === 'medium').length,
    low: deduped.filter((f) => f.severity === 'low').length,
    docsLoaded: docs.filter((d) => d.exists).map((d) => d.kind),
    customRulesCount:
      rules.forbidPatterns.length +
      rules.protectedPaths.length +
      rules.requiredFiles.length +
      rules.forbidDeps.length,
    directivesCount: rules.directivesCount,
  };

  const ok =
    failOn === 'none'
      ? true
      : !deduped.some((f) => SEVERITY_RANK[f.severity] >= SEVERITY_RANK[failOn]);

  return {
    schemaVersion: 1,
    ok,
    failOn,
    diffSource: diff.source,
    stats,
    findings: deduped,
    aiReview: options.aiReview ?? { enabled: false, findingsCount: 0 },
    warnings,
  };
}
