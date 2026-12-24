import fs from 'node:fs';
import path from 'node:path';
import {
  PRINCIPLE_FILES,
  PRINCIPLE_ORDER,
  type ForbidDepRule,
  type ForbidPatternRule,
  type ParsedDirective,
  type ParsedPrincipleDoc,
  type PrincipleKind,
  type ProtectedPathRule,
  type RequiredFileRule,
  type Severity,
} from './types.js';

const VALID_SEVERITIES = new Set<Severity>(['critical', 'high', 'medium', 'low']);

const PLACEHOLDER_REGEX = /\[TODO:[^\]]*\]|<!--\s*TODO[^>]*-->|\bTBD\b/gi;

const DIRECTIVE_NEVER_REGEX = /\b(NEVER|MUST\s+NOT|DO\s+NOT|DON'T|FORBIDDEN)\b/i;
const DIRECTIVE_MUST_REGEX = /\b(MUST|REQUIRED|ALWAYS)\b/i;

function stripInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      if (line[i + 1] === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      if (line[i - 1] !== '\\') inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1] ?? '')) {
        return line.slice(0, i).trimEnd();
      }
    }
  }
  return line;
}

function parseScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === '[]') return [];
  if (s === '{}') return {};

  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitInlineArray(inner).map((item) => parseScalar(item));
  }
  return s;
}

function splitInlineArray(inner: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] ?? '';
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && inner[i - 1] !== '\\') inDouble = !inDouble;
    if (ch === ',' && !inSingle && !inDouble) {
      parts.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

interface RawYamlLine {
  indent: number;
  text: string;
  lineNo: number;
}

/**
 * Parses the small YAML subset used in principle-doc frontmatter:
 * scalars, string arrays, and arrays of objects (with scalar or string-array properties).
 */
export function parseSimpleYaml(
  yamlText: string,
): { data: Record<string, unknown>; warnings: string[] } {
  const data: Record<string, unknown> = {};
  const warnings: string[] = [];

  const lines: RawYamlLine[] = yamlText
    .split(/\r?\n/)
    .map((raw, idx) => {
      const cleaned = stripInlineComment(raw);
      const indent = cleaned.length - cleaned.trimStart().length;
      return { indent, text: cleaned.trim(), lineNo: idx + 1 };
    })
    .filter((l) => l.text.length > 0 && !l.text.startsWith('#'));

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const kv = line.text.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv || line.indent !== 0) {
      warnings.push(`Frontmatter line ${line.lineNo}: ignored "${line.text}"`);
      i++;
      continue;
    }

    const key = kv[1]!;
    const rest = (kv[2] ?? '').trim();
    if (rest.length > 0) {
      data[key] = parseScalar(rest);
      i++;
      continue;
    }

    // Parse indented block (list expected).
    const items: unknown[] = [];
    i++;
    while (i < lines.length && lines[i]!.indent > 0) {
      const itemLine = lines[i]!;
      const itemIndent = itemLine.indent;
      if (!itemLine.text.startsWith('-')) {
        warnings.push(`Frontmatter line ${itemLine.lineNo}: expected list item under "${key}"`);
        i++;
        continue;
      }

      const afterDash = itemLine.text.slice(1).trim();
      const objFirstProp = afterDash.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (objFirstProp) {
        const obj: Record<string, unknown> = {};
        const propKey = objFirstProp[1]!;
        const propRest = (objFirstProp[2] ?? '').trim();
        i++;
        if (propRest.length > 0) {
          obj[propKey] = parseScalar(propRest);
        } else {
          const nestedList: unknown[] = [];
          while (i < lines.length && lines[i]!.indent > itemIndent && lines[i]!.text.startsWith('-')) {
            nestedList.push(parseScalar(lines[i]!.text.slice(1)));
            i++;
          }
          obj[propKey] = nestedList;
        }

        while (i < lines.length && lines[i]!.indent > itemIndent && !lines[i]!.text.startsWith('-')) {
          const subLine = lines[i]!;
          const subKv = subLine.text.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
          if (!subKv) {
            warnings.push(`Frontmatter line ${subLine.lineNo}: ignored "${subLine.text}"`);
            i++;
            continue;
          }
          const subKey = subKv[1]!;
          const subRest = (subKv[2] ?? '').trim();
          const subIndent = subLine.indent;
          i++;
          if (subRest.length > 0) {
            obj[subKey] = parseScalar(subRest);
          } else {
            const nestedList: unknown[] = [];
            while (i < lines.length && lines[i]!.indent > subIndent && lines[i]!.text.startsWith('-')) {
              nestedList.push(parseScalar(lines[i]!.text.slice(1)));
              i++;
            }
            obj[subKey] = nestedList;
          }
        }
        items.push(obj);
      } else {
        items.push(parseScalar(afterDash));
        i++;
      }
    }

    data[key] = items;
  }

  return { data, warnings };
}

export function extractFrontmatter(raw: string): {
  frontmatter: Record<string, unknown>;
  body: string;
  bodyStartLine: number;
  warnings: string[];
} {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { frontmatter: {}, body: raw, bodyStartLine: 1, warnings: [] };
  }
  const yamlBlock = match[1] ?? '';
  const { data, warnings } = parseSimpleYaml(yamlBlock);
  const consumedLines = match[0].split(/\r?\n/).length - 1;
  return {
    frontmatter: data,
    body: raw.slice(match[0].length),
    bodyStartLine: consumedLines + 1,
    warnings,
  };
}

function asSeverity(value: unknown, fallback: Severity): Severity {
  if (typeof value === 'string' && VALID_SEVERITIES.has(value as Severity)) {
    return value as Severity;
  }
  return fallback;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return out.length > 0 ? out : undefined;
}

function extractDirectives(
  body: string,
  bodyStartLine: number,
  kind: PrincipleKind,
  source: string,
): ParsedDirective[] {
  const directives: ParsedDirective[] = [];
  const lines = body.split(/\r?\n/);
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    if (rawLine.trim().startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const bullet = rawLine.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (!bullet?.[1]) continue;
    const text = bullet[1].trim();
    if (text.includes('[TODO:')) continue;

    if (DIRECTIVE_NEVER_REGEX.test(text)) {
      directives.push({ principle: kind, kind: 'never', text, line: bodyStartLine + i, source });
    } else if (DIRECTIVE_MUST_REGEX.test(text)) {
      directives.push({ principle: kind, kind: 'must', text, line: bodyStartLine + i, source });
    }
  }

  return directives;
}

function extractPlaceholders(body: string): string[] {
  const matches = body.match(PLACEHOLDER_REGEX);
  return matches ? [...matches] : [];
}

function countWords(body: string): number {
  const stripped = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\[TODO:[^\]]*\]/gi, ' ')
    .replace(/[#>*_`~|[\]()-]/g, ' ');
  const cjkChars = (stripped.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const latinWords = stripped
    .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
  return latinWords + Math.ceil(cjkChars / 2);
}

export function parsePrincipleDoc(
  kind: PrincipleKind,
  relativePath: string,
  raw: string,
  exists = true,
): ParsedPrincipleDoc {
  if (!exists) {
    return {
      kind,
      relativePath,
      exists: false,
      raw: '',
      body: '',
      frontmatter: {},
      forbidPatterns: [],
      protectedPaths: [],
      requiredFiles: [],
      forbidDeps: [],
      disableBuiltinRules: false,
      ignorePaths: [],
      directives: [],
      placeholders: [],
      wordCount: 0,
      warnings: [],
    };
  }

  const { frontmatter, body, bodyStartLine, warnings } = extractFrontmatter(raw);
  const forbidPatterns: ForbidPatternRule[] = [];
  const protectedPaths: ProtectedPathRule[] = [];
  const requiredFiles: RequiredFileRule[] = [];
  const forbidDeps: ForbidDepRule[] = [];

  const rawPatterns = frontmatter.forbid_patterns;
  if (Array.isArray(rawPatterns)) {
    rawPatterns.forEach((entry, idx) => {
      if (typeof entry === 'string' && entry.trim()) {
        forbidPatterns.push({
          id: `${kind}-pattern-${idx + 1}`,
          pattern: entry.trim(),
          message: `Matched forbidden pattern from ${relativePath}: ${entry.trim()}`,
          severity: 'high',
          principle: kind,
          source: relativePath,
        });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        if (typeof obj.pattern !== 'string' || !obj.pattern.trim()) {
          warnings.push(`${relativePath}: forbid_patterns[${idx}] is missing a valid "pattern".`);
          return;
        }
        const pattern = obj.pattern.trim();
        forbidPatterns.push({
          id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${kind}-pattern-${idx + 1}`,
          pattern,
          flags: typeof obj.flags === 'string' ? obj.flags : undefined,
          message:
            typeof obj.message === 'string' && obj.message.trim()
              ? obj.message.trim()
              : `Matched forbidden pattern from ${relativePath}: ${pattern}`,
          severity: asSeverity(obj.severity, 'high'),
          files: asStringArray(obj.files),
          principle: kind,
          source: relativePath,
        });
      }
    });
  }

  // Validate regexes eagerly so bad rules produce clear warnings.
  const validPatterns: ForbidPatternRule[] = [];
  for (const rule of forbidPatterns) {
    try {
      new RegExp(rule.pattern, rule.flags ?? '');
      validPatterns.push(rule);
    } catch (err) {
      warnings.push(
        `${relativePath}: invalid regex "${rule.pattern}" (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }

  const rawProtected = frontmatter.protected_paths;
  if (Array.isArray(rawProtected)) {
    rawProtected.forEach((entry, idx) => {
      if (typeof entry === 'string' && entry.trim()) {
        protectedPaths.push({
          id: `${kind}-protected-${idx + 1}`,
          path: entry.trim(),
          message: `Modified protected path "${entry.trim()}" declared in ${relativePath}.`,
          severity: kind === 'security' ? 'high' : 'medium',
          principle: kind,
          source: relativePath,
        });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        if (typeof obj.path !== 'string' || !obj.path.trim()) return;
        const p = obj.path.trim();
        protectedPaths.push({
          id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${kind}-protected-${idx + 1}`,
          path: p,
          message:
            typeof obj.message === 'string' && obj.message.trim()
              ? obj.message.trim()
              : `Modified protected path "${p}" declared in ${relativePath}.`,
          severity: asSeverity(obj.severity, kind === 'security' ? 'high' : 'medium'),
          principle: kind,
          source: relativePath,
        });
      }
    });
  }

  const rawRequired = frontmatter.required_files;
  if (Array.isArray(rawRequired)) {
    rawRequired.forEach((entry, idx) => {
      if (typeof entry === 'string' && entry.trim()) {
        requiredFiles.push({
          id: `${kind}-required-${idx + 1}`,
          path: entry.trim(),
          message: `Required file "${entry.trim()}" (declared in ${relativePath}) is missing.`,
          severity: 'high',
          principle: kind,
          source: relativePath,
        });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        if (typeof obj.path !== 'string' || !obj.path.trim()) return;
        const p = obj.path.trim();
        requiredFiles.push({
          id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${kind}-required-${idx + 1}`,
          path: p,
          message:
            typeof obj.message === 'string' && obj.message.trim()
              ? obj.message.trim()
              : `Required file "${p}" (declared in ${relativePath}) is missing.`,
          severity: asSeverity(obj.severity, 'high'),
          principle: kind,
          source: relativePath,
        });
      }
    });
  }

  const rawDeps = frontmatter.forbid_deps;
  if (Array.isArray(rawDeps)) {
    rawDeps.forEach((entry, idx) => {
      if (typeof entry === 'string' && entry.trim()) {
        forbidDeps.push({
          id: `${kind}-dep-${idx + 1}`,
          name: entry.trim(),
          message: `Forbidden dependency "${entry.trim()}" (declared in ${relativePath}) was added.`,
          severity: 'high',
          principle: kind,
          source: relativePath,
        });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        if (typeof obj.name !== 'string' || !obj.name.trim()) return;
        const name = obj.name.trim();
        forbidDeps.push({
          id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${kind}-dep-${idx + 1}`,
          name,
          message:
            typeof obj.message === 'string' && obj.message.trim()
              ? obj.message.trim()
              : `Forbidden dependency "${name}" (declared in ${relativePath}) was added.`,
          severity: asSeverity(obj.severity, 'high'),
          principle: kind,
          source: relativePath,
        });
      }
    });
  }

  const updated =
    typeof frontmatter.updated === 'string' ? frontmatter.updated.trim() : undefined;
  const disableBuiltinRules = frontmatter.disable_builtin_rules === true;
  const ignorePaths = asStringArray(frontmatter.ignore_paths) ?? [];

  return {
    kind,
    relativePath,
    exists: true,
    raw,
    body,
    frontmatter,
    updated,
    forbidPatterns: validPatterns,
    protectedPaths,
    requiredFiles,
    forbidDeps,
    disableBuiltinRules,
    ignorePaths,
    directives: extractDirectives(body, bodyStartLine, kind, relativePath),
    placeholders: extractPlaceholders(body),
    wordCount: countWords(body),
    warnings,
  };
}

export function loadPrincipleDocs(rootDir: string): ParsedPrincipleDoc[] {
  const absRoot = path.resolve(rootDir);
  return PRINCIPLE_ORDER.map((kind) => {
    const rel = PRINCIPLE_FILES[kind];
    const abs = path.join(absRoot, rel);
    if (!fs.existsSync(abs)) {
      return parsePrincipleDoc(kind, rel, '', false);
    }
    const raw = fs.readFileSync(abs, 'utf8');
    return parsePrincipleDoc(kind, rel, raw, true);
  });
}
