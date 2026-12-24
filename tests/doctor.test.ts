import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runDoctor } from '../src/doctor.js';
import { injectAgentContextFiles } from '../src/injector.js';
import { scanRepository } from '../src/scanner.js';
import { generatePrincipleDocs, writePrincipleDocs } from '../src/templates.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pds-doc-'));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): void {
  execFileSync('git', args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: 'ignore',
  });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('runDoctor', () => {
  it('scores an empty repo low with actionable recommendations', () => {
    const dir = makeTempDir();
    const report = runDoctor(dir);
    expect(report.score).toBeLessThan(20);
    expect(report.grade).toBe('F');
    expect(report.recommendations.length).toBeGreaterThanOrEqual(4);
  });

  it('scores a fully filled, rule-backed, agent-linked repo as Grade A', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"demo"}');
    fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n\nDemo project.');

    const docs = generatePrincipleDocs(
      scanRepository(dir),
      {
        projectGoal:
          'Provide fast, predictable local tooling for developers automating release notes across small TypeScript monorepos without requiring cloud services or external accounts.',
        targetUser:
          'Maintainers and solo developers shipping libraries and CLIs who want zero-config reliability and crisp terminal diagnostics on every commit.',
        nonGoals:
          'No hosted SaaS control plane, no user accounts, no remote telemetry, and no plugin runtime for arbitrary third-party JavaScript execution.',
        designAesthetic:
          'Quiet, minimal terminal typography with crisp status labels, clear error remediation, clean machine-readable JSON output, and automatic NO_COLOR compliance.',
        designAntiPatterns:
          'Never emit decorative banners when stdout is piped, never swallow errors silently, and never add noisy multi-line warnings for routine operations.',
        securityBoundaries:
          'Treat git diffs, YAML frontmatter, file paths, and package manifests as untrusted input. Validate regex rules safely and never invoke a shell with interpolated arguments.',
        securityOutOfScope:
          'Local-only CLI with no multi-tenant server, no persistent session store, and no inbound HTTP listener, so server-side CSRF and cookie protections are explicitly out of scope.',
      },
      '2026-12-24',
    );
    // Remove remaining starter TODO markers to simulate a finished repo.
    for (const k of ['product', 'design', 'security'] as const) {
      docs[k] = docs[k].replace(/\[TODO:[^\]]*\]/g, 'Defined concrete repository workflow and ownership expectations.');
    }
    writePrincipleDocs({ rootDir: dir, docs });
    injectAgentContextFiles({ rootDir: dir });

    const report = runDoctor(dir);
    expect(report.score).toBeGreaterThanOrEqual(95);
    expect(report.grade).toBe('A');
    expect(report.recommendations).toEqual([]);
  });

  it('detects stale principle docs after significant code drift in git history', () => {
    const dir = makeTempDir();
    git(dir, ['init', '-b', 'main']);
    git(dir, ['config', 'user.name', 'Test']);
    git(dir, ['config', 'user.email', 'test@example.com']);

    const docs = generatePrincipleDocs(scanRepository(dir), {}, '2026-01-01');
    writePrincipleDocs({ rootDir: dir, docs });
    injectAgentContextFiles({ rootDir: dir });
    git(dir, ['add', '.']);
    git(dir, ['commit', '-m', 'chore: add principles'], {
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    });

    for (let i = 1; i <= 21; i++) {
      fs.writeFileSync(path.join(dir, `file${i}.ts`), `export const v${i} = ${i};\n`);
      git(dir, ['add', `file${i}.ts`]);
      const date = `2026-06-${String(i).padStart(2, '0')}T00:00:00Z`;
      git(dir, ['commit', '-m', `feat: change ${i}`], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      });
    }

    const report = runDoctor(dir, Date.parse('2026-12-24T00:00:00Z'));
    expect(report.docs.every((d) => d.stale)).toBe(true);
    expect(report.docs.every((d) => d.commitsSinceUpdate === 21)).toBe(true);
    expect(report.recommendations.some((r) => r.includes('drifted'))).toBe(true);
  });
});
