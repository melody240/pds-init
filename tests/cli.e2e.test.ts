import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(here, '../dist/cli.js');

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pds-e2e-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function runCli(args: string[], cwd: string, env?: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      NO_COLOR: '1',
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
      ...env,
    },
  });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CLI end-to-end', () => {
  it('supports --help, --version, and rejects unknown commands', () => {
    const dir = makeTempRepo();
    expect(runCli(['--version'], dir).stdout.trim()).toBe('0.1.0');
    expect(runCli(['--help'], dir).stdout).toContain('pds-init check');
    const bad = runCli(['wat'], dir);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('Unknown command');
  });

  it('runs init --dry-run, init --yes, idempotent re-run, doctor, and check against intentional violations', () => {
    const dir = makeTempRepo();
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'shop-ui', dependencies: { react: '19.0.0' } }),
    );
    fs.writeFileSync(path.join(dir, 'README.md'), '# shop-ui\n\nSimple storefront.');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/index.tsx'), 'export const app = "ok";\n');

    // Dry run touches nothing.
    const dry = runCli(['init', '--yes', '--dry-run'], dir);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain('[dry-run]');
    expect(fs.existsSync(path.join(dir, 'docs/PRODUCT.md'))).toBe(false);

    // Real init creates 3 docs + CLAUDE.md + AGENTS.md.
    const init1 = runCli(['--yes'], dir);
    expect(init1.status).toBe(0);
    expect(fs.existsSync(path.join(dir, 'docs/PRODUCT.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'docs/DESIGN.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'docs/SECURITY.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'CLAUDE.md'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'AGENTS.md'))).toBe(true);

    // Second init is idempotent.
    const init2 = runCli(['init', '--yes'], dir);
    expect(init2.status).toBe(0);
    expect(init2.stdout).toContain('skip');

    // Doctor reports JSON and honors --min-score.
    const docJson = runCli(['doctor', '--format', 'json'], dir);
    expect(docJson.status).toBe(0);
    const parsedDoc = JSON.parse(docJson.stdout);
    expect(parsedDoc.score).toBeGreaterThanOrEqual(60);
    const docStrict = runCli(['doctor', '--min-score', '99'], dir);
    expect(docStrict.status).toBe(1);

    // Commit baseline.
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'chore: initial baseline'], { cwd: dir, stdio: 'ignore' });

    // Clean check passes.
    const clean = runCli(['check', '--format', 'json'], dir);
    expect(clean.status).toBe(0);
    expect(JSON.parse(clean.stdout).ok).toBe(true);

    // Introduce intentional violations against SECURITY.md + DESIGN.md.
    const fakeSecret = 'sk-proj-' + 'Q'.repeat(30);
    fs.writeFileSync(
      path.join(dir, 'src/bad.tsx'),
      [
        `const key = "${fakeSecret}";`,
        'const url = "http://insecure.acme.internal/api";',
        'alert("danger");',
        'export const x = <div dangerouslySetInnerHTML={{ __html: key }} />;',
      ].join('\n'),
    );
    execFileSync('git', ['add', 'src/bad.tsx'], { cwd: dir, stdio: 'ignore' });

    const badCheck = runCli(['check', '--staged', '--format', 'markdown'], dir);
    expect(badCheck.status).toBe(1);
    expect(badCheck.stdout).toContain('<!-- pds-init-report -->');
    expect(badCheck.stdout).toContain('builtin-secret-ai-key');
    expect(badCheck.stdout).not.toContain(fakeSecret);
    expect(badCheck.stdout).toContain('security-no-unsafe-http');
    expect(badCheck.stdout).toContain('design-no-inline-alert');
    expect(badCheck.stdout).toContain('builtin-xss-dom-sink');

    // --ai without API key exits 2 with helpful hint.
    const noAiKey = runCli(['check', '--staged', '--ai'], dir);
    expect(noAiKey.status).toBe(2);
    expect(noAiKey.stderr).toContain('ANTHROPIC_API_KEY');
  });

  it('supports --cwd flag and --base comparison', () => {
    const dir = makeTempRepo();
    const otherCwd = makeTempRepo();

    fs.writeFileSync(path.join(dir, 'a.ts'), 'export const a = 1;\n');
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'base'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['checkout', '-b', 'feat/bad'], { cwd: dir, stdio: 'ignore' });
    fs.writeFileSync(path.join(dir, 'b.ts'), 'export const run = (x: string) => eval(x);\n');
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'add eval'], { cwd: dir, stdio: 'ignore' });

    const res = runCli(['check', '--cwd', dir, '--base', 'main', '--format', 'json'], otherCwd);
    expect(res.status).toBe(1);
    const report = JSON.parse(res.stdout);
    expect(report.diffSource).toContain('main');
    expect(report.findings.some((f: { id: string }) => f.id === 'builtin-exec-eval')).toBe(true);
  });
});
