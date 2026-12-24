import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyMarkerBlock,
  buildAgentContextBlock,
  injectAgentContextFiles,
} from '../src/injector.js';
import { parsePrincipleDoc } from '../src/rules.js';
import { scanRepository } from '../src/scanner.js';
import { generatePrincipleDocs, writePrincipleDocs } from '../src/templates.js';
import { MARKER_END, MARKER_START } from '../src/types.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pds-tpl-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('templates & writer', () => {
  it('generates valid frontmatter docs that round-trip through parsePrincipleDoc with zero warnings', () => {
    const dir = makeTempDir();
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'ui-app', dependencies: { react: '19.0.0', tailwindcss: '4.0.0' } }),
    );
    fs.writeFileSync(path.join(dir, 'README.md'), '# ui-app\n\nMinimal design studio app.');
    const scan = scanRepository(dir);
    const docs = generatePrincipleDocs(scan, {}, '2026-12-24');

    const product = parsePrincipleDoc('product', 'docs/PRODUCT.md', docs.product);
    const design = parsePrincipleDoc('design', 'docs/DESIGN.md', docs.design);
    const security = parsePrincipleDoc('security', 'docs/SECURITY.md', docs.security);

    expect(product.warnings).toEqual([]);
    expect(design.warnings).toEqual([]);
    expect(security.warnings).toEqual([]);
    expect(product.requiredFiles.map((r) => r.path)).toEqual(['package.json', 'README.md']);
    expect(design.forbidPatterns.some((p) => p.id === 'design-no-inline-alert')).toBe(true);
    expect(security.protectedPaths.map((p) => p.path)).toContain('.env');
    expect(security.forbidPatterns.some((p) => p.id === 'security-no-unsafe-http')).toBe(true);
    expect(product.directives.length).toBeGreaterThanOrEqual(3);
    expect(security.directives.length).toBeGreaterThanOrEqual(4);
  });

  it('replaces TODO placeholders when interactive answers are supplied', () => {
    const dir = makeTempDir();
    const scan = scanRepository(dir);
    const docs = generatePrincipleDocs(
      scan,
      {
        projectGoal: 'Fast local CLI for generating changelog notes.',
        nonGoals: 'No cloud sync or hosted dashboard.',
        designAntiPatterns: 'Never swallow stderr or emit color when piped.',
        securityBoundaries: 'Local-only CLI; never execute shell strings.',
      },
      '2026-12-24',
    );
    expect(docs.product).toContain('Fast local CLI for generating changelog notes.');
    expect(docs.product).toContain('No cloud sync or hosted dashboard.');
    expect(docs.design).toContain('Never swallow stderr or emit color when piped.');
    expect(docs.security).toContain('Local-only CLI; never execute shell strings.');
  });

  it('supports dry-run, skip existing, and --force overwrite', () => {
    const dir = makeTempDir();
    const scan = scanRepository(dir);
    const docs = generatePrincipleDocs(scan, {}, '2026-12-24');

    const dry = writePrincipleDocs({ rootDir: dir, docs, dryRun: true });
    expect(dry.every((r) => r.action === 'created')).toBe(true);
    expect(fs.existsSync(path.join(dir, 'docs/PRODUCT.md'))).toBe(false);

    const first = writePrincipleDocs({ rootDir: dir, docs });
    expect(first.every((r) => r.action === 'created')).toBe(true);

    fs.writeFileSync(path.join(dir, 'docs/PRODUCT.md'), '# custom', 'utf8');
    const second = writePrincipleDocs({ rootDir: dir, docs, force: false });
    expect(second.find((r) => r.path === 'docs/PRODUCT.md')?.action).toBe('skipped');
    expect(fs.readFileSync(path.join(dir, 'docs/PRODUCT.md'), 'utf8')).toBe('# custom');

    const forced = writePrincipleDocs({ rootDir: dir, docs, force: true });
    expect(forced.find((r) => r.path === 'docs/PRODUCT.md')?.action).toBe('overwritten');
    expect(fs.readFileSync(path.join(dir, 'docs/PRODUCT.md'), 'utf8')).toContain('PRODUCT.md');
  });
});

describe('injector', () => {
  it('creates CLAUDE.md and AGENTS.md when no agent context files exist', () => {
    const dir = makeTempDir();
    const res = injectAgentContextFiles({ rootDir: dir });
    expect(res.map((r) => `${r.path}:${r.action}`)).toEqual([
      'CLAUDE.md:created',
      'AGENTS.md:created',
    ]);
    expect(fs.existsSync(path.join(dir, '.cursorrules'))).toBe(false);
    const claude = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
    expect(claude).toContain(MARKER_START);
    expect(claude).toContain('docs/SECURITY.md');
    expect(claude).toContain(MARKER_END);
  });

  it('appends and updates idempotently inside existing files without touching surrounding text', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, '.cursorrules'), 'Always use tabs.\n', 'utf8');

    const first = injectAgentContextFiles({ rootDir: dir });
    expect(first).toHaveLength(1);
    expect(first[0]?.path).toBe('.cursorrules');
    expect(first[0]?.action).toBe('updated');

    const second = injectAgentContextFiles({ rootDir: dir });
    expect(second[0]?.action).toBe('skipped');

    const content = fs.readFileSync(path.join(dir, '.cursorrules'), 'utf8');
    expect(content.startsWith('Always use tabs.\n\n<!-- pds-init:start -->')).toBe(true);
    expect(content.match(/pds-init:start/g)).toHaveLength(1);
  });

  it('refuses to corrupt files with malformed markers', () => {
    const out = applyMarkerBlock(`# Notes\n${MARKER_START}\norphan`, buildAgentContextBlock());
    expect(out.status).toBe('error');
    expect(out.reason).toContain('Malformed');

    const reversed = applyMarkerBlock(
      `${MARKER_END}\nmiddle\n${MARKER_START}`,
      buildAgentContextBlock(),
    );
    expect(reversed.status).toBe('error');
  });
});
