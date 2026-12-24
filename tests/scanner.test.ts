import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scanRepository } from '../src/scanner.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pds-scan-'));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('scanRepository', () => {
  it('detects TypeScript/Next.js/Tailwind stack and security signals with evidence', () => {
    const dir = makeTempDir();
    write(
      dir,
      'package.json',
      JSON.stringify({
        name: 'acme-web',
        description: 'Customer billing portal',
        version: '1.2.0',
        dependencies: {
          next: '15.0.0',
          react: '19.0.0',
          'next-auth': '5.0.0',
          '@prisma/client': '6.0.0',
          stripe: '17.0.0',
        },
        devDependencies: {
          tailwindcss: '4.0.0',
          vitest: '3.0.0',
        },
      }),
    );
    write(dir, 'pnpm-lock.yaml', 'lockfileVersion: 9.0');
    write(dir, 'components.json', '{}');
    write(dir, 'src/app/page.tsx', 'export default function Page() { return <main>Hi</main>; }');
    write(
      dir,
      'src/lib/api.ts',
      'export async function run() { const key = process.env.API_KEY; return fetch("https://api.example.com", { headers: { Authorization: `Bearer ${key}` } }); }',
    );
    write(dir, 'tests/page.test.ts', 'it("works", () => {})');
    write(dir, '.github/workflows/ci.yml', 'name: ci');
    write(dir, 'CLAUDE.md', '# Claude');

    const scan = scanRepository(dir);

    expect(scan.name).toBe('acme-web');
    expect(scan.description).toBe('Customer billing portal');
    expect(scan.version).toBe('1.2.0');
    expect(scan.packageManager).toBe('pnpm');
    expect(scan.languages).toContain('TypeScript');
    expect(scan.frameworks).toEqual(expect.arrayContaining(['Next.js', 'React']));
    expect(scan.uiStack).toEqual(expect.arrayContaining(['Tailwind CSS', 'shadcn/ui']));
    expect(scan.hasUI).toBe(true);
    expect(scan.hasTests).toBe(true);
    expect(scan.hasCI).toBe(true);
    expect(scan.existingAgentFiles).toEqual(['CLAUDE.md']);
    expect(scan.securitySignals.auth.detected).toBe(true);
    expect(scan.securitySignals.database.detected).toBe(true);
    expect(scan.securitySignals.payments.detected).toBe(true);
    expect(scan.securitySignals.secrets.detected).toBe(true);
    expect(scan.securitySignals.network.detected).toBe(true);
    expect(scan.securitySignals.network.evidence).toContain('src/lib/api.ts');
  });

  it('detects Python pyproject.toml and falls back to README summary', () => {
    const dir = makeTempDir();
    write(
      dir,
      'pyproject.toml',
      `[project]
name = "fast-worker"
version = "0.3.0"
dependencies = [
  "fastapi>=0.115",
  "sqlalchemy>=2.0",
]
`,
    );
    write(dir, 'uv.lock', '');
    write(
      dir,
      'README.md',
      `# fast-worker

![CI](https://img.shields.io/badge/ci-pass-green)

Processes background billing jobs reliably with FastAPI workers.
`,
    );
    write(dir, 'app/main.py', 'import subprocess\nsubprocess.run(["echo", "hi"])\n');

    const scan = scanRepository(dir);

    expect(scan.name).toBe('fast-worker');
    expect(scan.packageManager).toBe('uv');
    expect(scan.languages).toContain('Python');
    expect(scan.frameworks).toContain('FastAPI');
    expect(scan.description).toContain('Processes background billing jobs');
    expect(scan.securitySignals.database.detected).toBe(true);
    expect(scan.securitySignals.exec.detected).toBe(true);
    expect(scan.hasUI).toBe(false);
  });

  it('detects Rust Cargo.toml and Go go.mod manifests', () => {
    const rustDir = makeTempDir();
    write(
      rustDir,
      'Cargo.toml',
      `[package]
name = "edge-proxy"
version = "0.1.0"
description = "Lightweight HTTP proxy"

[dependencies]
axum = "0.8"
tokio = { version = "1", features = ["full"] }
`,
    );
    write(rustDir, 'src/main.rs', 'fn main() {}');
    const rustScan = scanRepository(rustDir);
    expect(rustScan.name).toBe('edge-proxy');
    expect(rustScan.languages).toContain('Rust');
    expect(rustScan.frameworks).toEqual(expect.arrayContaining(['Axum', 'Tokio']));
    expect(rustScan.packageManager).toBe('cargo');

    const goDir = makeTempDir();
    write(
      goDir,
      'go.mod',
      `module github.com/acme/gateway

go 1.23

require (
\tgithub.com/gin-gonic/gin v1.10.0
)
`,
    );
    write(goDir, 'main.go', 'package main\nfunc main() {}\n');
    const goScan = scanRepository(goDir);
    expect(goScan.name).toBe('gateway');
    expect(goScan.languages).toContain('Go');
    expect(goScan.frameworks).toContain('Gin');
    expect(goScan.packageManager).toBe('go');
  });
});
