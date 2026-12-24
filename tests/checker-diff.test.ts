import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { matchesAnyGlob, runChecks } from '../src/checker.js';
import { parseUnifiedDiff } from '../src/diff.js';
import { formatCheckJson, formatCheckMarkdown, formatCheckText } from '../src/formatters.js';
import { parsePrincipleDoc } from '../src/rules.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pds-chk-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('glob matcher', () => {
  it('matches nested and basename globs accurately', () => {
    expect(matchesAnyGlob('src/auth/login.ts', ['**/auth/**'])).toBe(true);
    expect(matchesAnyGlob('apps/web/.env.production', ['.env.*'])).toBe(true);
    expect(matchesAnyGlob('src/ui/Button.tsx', ['src/**/*.tsx'])).toBe(true);
    expect(matchesAnyGlob('src/ui/Button.css', ['src/**/*.tsx'])).toBe(false);
    expect(matchesAnyGlob('src/colors.ts', ['src/**/*', '!src/colors.ts'])).toBe(false);
    expect(matchesAnyGlob('src/cli.ts', ['src/**/*', '!src/colors.ts'])).toBe(true);
  });
});

describe('parseUnifiedDiff', () => {
  it('tracks added line numbers, renames, deletions, and binaries', () => {
    const raw = `diff --git a/src/app.ts b/src/app.ts
index 1111111..2222222 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
 const d = 5;
diff --git a/old.ts b/new.ts
similarity index 100%
rename from old.ts
rename to new.ts
diff --git a/logo.png b/logo.png
new file mode 100644
Binary files /dev/null and b/logo.png differ
`;
    const parsed = parseUnifiedDiff(raw, 'test');
    expect(parsed.files).toHaveLength(3);
    expect(parsed.files[0]?.additions).toBe(2);
    expect(parsed.files[0]?.deletions).toBe(1);
    const adds = parsed.files[0]?.hunks[0]?.lines.filter((l) => l.type === 'add');
    expect(adds?.map((l) => l.newLine)).toEqual([2, 3]);
    expect(parsed.files[1]?.status).toBe('renamed');
    expect(parsed.files[1]?.oldPath).toBe('old.ts');
    expect(parsed.files[1]?.path).toBe('new.ts');
    expect(parsed.files[2]?.binary).toBe(true);
  });
});

describe('runChecks', () => {
  it('catches hardcoded secrets (redacted), dangerous sinks, CORS wildcard, and sensitive files', () => {
    const dir = makeTempDir();
    const fakeAws = 'AKIA' + '1234567890ABCDEF';
    const fakeOpenAi = 'sk-proj-' + 'Z'.repeat(30);
    const diffRaw = `diff --git a/.env.production b/.env.production
new file mode 100644
--- /dev/null
+++ b/.env.production
@@ -0,0 +1 @@
+MODE=prod
diff --git a/src/server.ts b/src/server.ts
new file mode 100644
--- /dev/null
+++ b/src/server.ts
@@ -0,0 +1,8 @@
+const awsKey = "${fakeAws}";
+const aiKey = "${fakeOpenAi}";
+const placeholder = { apiKey: "your_example_key_here" };
+const out = eval(userInput);
+const html = { dangerouslySetInnerHTML: { __html: userInput } };
+execSync(\`ls \${dir}\`);
+res.setHeader("Access-Control-Allow-Origin", "*");
+const skipAuth = true;
`;
    const diff = parseUnifiedDiff(diffRaw, 'staged');
    const report = runChecks({ rootDir: dir, docs: [], diff, failOn: 'high' });

    expect(report.ok).toBe(false);
    const ids = report.findings.map((f) => f.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'builtin-sensitive-env-file',
        'builtin-secret-aws-key',
        'builtin-secret-ai-key',
        'builtin-exec-eval',
        'builtin-xss-dom-sink',
        'builtin-cmd-injection',
        'builtin-cors-wildcard',
        'builtin-auth-bypass',
      ]),
    );
    expect(ids).not.toContain('builtin-secret-generic-assignment');

    // Verify secrets are redacted in snippets and formatters!
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(fakeAws);
    expect(serialized).not.toContain(fakeOpenAi);

    const md = formatCheckMarkdown(report);
    expect(md).toContain('<!-- pds-init-report -->');
    expect(md).toContain('❌ Failed');
    expect(md).toContain('| Severity | Principle | Location |');
    expect(md).not.toContain(fakeAws);

    const txt = formatCheckText(report, false);
    expect(txt).toContain('FAIL');
    expect(JSON.parse(formatCheckJson(report)).ok).toBe(false);
  });

  it('enforces custom forbid_patterns, protected_paths, required_files, forbid_deps, and pds-ignore', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), '{}');

    const designDoc = parsePrincipleDoc(
      'design',
      'docs/DESIGN.md',
      `---
principle: design
forbid_patterns:
  - id: no-inline-hex
    pattern: '#[0-9a-fA-F]{6}'
    severity: high
    message: 'Use CSS tokens instead of raw hex.'
    files:
      - 'src/**/*.tsx'
  - id: no-alert
    pattern: '\\balert\\('
    severity: medium
    message: 'No browser alert().'
forbid_deps:
  - name: moment
    severity: high
    message: 'Use Temporal or date-fns instead of moment.'
required_files:
  - LICENSE
---
# DESIGN.md
`,
    );

    const securityDoc = parsePrincipleDoc(
      'security',
      'docs/SECURITY.md',
      `---
principle: security
protected_paths:
  - path: '**/auth/**'
    severity: high
---
# SECURITY.md
`,
    );

    const diffRaw = `diff --git a/src/Button.tsx b/src/Button.tsx
new file mode 100644
--- /dev/null
+++ b/src/Button.tsx
@@ -0,0 +1,3 @@
+export const bg = "#ff00aa";
+export const ok = "#00ff00"; // pds-ignore: no-inline-hex
+alert("hi");
diff --git a/src/auth/session.ts b/src/auth/session.ts
--- a/src/auth/session.ts
+++ b/src/auth/session.ts
@@ -1,1 +1,2 @@
 export const x = 1;
+export const y = 2;
diff --git a/package.json b/package.json
--- a/package.json
+++ b/package.json
@@ -1,2 +1,5 @@
 {
+  "dependencies": {
+    "moment": "^2.30.1"
+  }
 }
`;
    const report = runChecks({
      rootDir: dir,
      docs: [designDoc, securityDoc],
      diff: parseUnifiedDiff(diffRaw, 'test'),
      failOn: 'high',
    });

    expect(report.ok).toBe(false);
    const ids = report.findings.map((f) => f.id);
    expect(ids).toContain('no-inline-hex');
    expect(report.findings.filter((f) => f.id === 'no-inline-hex')).toHaveLength(1);
    expect(ids).toContain('no-alert');
    expect(ids).toContain('design-dep-1');
    expect(ids).toContain('design-required-1');
    expect(ids).toContain('security-protected-1');
  });

  it('respects failOn threshold and allows clean diffs to pass', () => {
    const dir = makeTempDir();
    const diffRaw = `diff --git a/src/app.ts b/src/app.ts
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,1 +1,2 @@
 export const a = 1;
+res.setHeader("Access-Control-Allow-Origin", "*");
`;
    const diff = parseUnifiedDiff(diffRaw, 'test');

    const highThreshold = runChecks({ rootDir: dir, docs: [], diff, failOn: 'high' });
    expect(highThreshold.stats.medium).toBe(1);
    expect(highThreshold.ok).toBe(true);

    const medThreshold = runChecks({ rootDir: dir, docs: [], diff, failOn: 'medium' });
    expect(medThreshold.ok).toBe(false);

    const noneThreshold = runChecks({ rootDir: dir, docs: [], diff, failOn: 'none' });
    expect(noneThreshold.ok).toBe(true);
  });

  it('skips codeOnly rules in comment-only lines while still catching secrets in comments', () => {
    const dir = makeTempDir();
    const fakeAws = 'AKIA' + '9999888877776666';
    const diffRaw = `diff --git a/src/notes.ts b/src/notes.ts
new file mode 100644
--- /dev/null
+++ b/src/notes.ts
@@ -0,0 +1,3 @@
+// Never call eval(userInput) or set innerHTML = raw
+/* Avoid skipAuth = true in prod */
+// leaked ${fakeAws}
`;
    const report = runChecks({ rootDir: dir, docs: [], diff: parseUnifiedDiff(diffRaw, 'test') });
    expect(report.findings.map((f) => f.id)).toEqual(['builtin-secret-aws-key']);
  });
});
