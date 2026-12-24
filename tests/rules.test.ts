import { describe, expect, it } from 'vitest';
import { parsePrincipleDoc, parseSimpleYaml } from '../src/rules.js';

describe('parseSimpleYaml', () => {
  it('parses scalars, inline arrays, block arrays, objects with nested arrays, and ignores comments', () => {
    const yaml = `
principle: security # inline comment
version: 2
disable_builtin_rules: false
ignore_paths: ['tests/**', "fixtures/*.ts"]
protected_paths:
  - '.env'
  - path: '**/auth/**'
    severity: critical
forbid_patterns:
  - id: no-danger
    pattern: 'foo\\(bar\\)'
    severity: high
    files:
      - 'src/**/*.ts'
      - 'app/**/*.tsx'
`;
    const { data, warnings } = parseSimpleYaml(yaml);
    expect(warnings).toEqual([]);
    expect(data.principle).toBe('security');
    expect(data.version).toBe(2);
    expect(data.disable_builtin_rules).toBe(false);
    expect(data.ignore_paths).toEqual(['tests/**', 'fixtures/*.ts']);
    expect(data.protected_paths).toEqual([
      '.env',
      { path: '**/auth/**', severity: 'critical' },
    ]);
    expect(data.forbid_patterns).toEqual([
      {
        id: 'no-danger',
        pattern: 'foo\\(bar\\)',
        severity: 'high',
        files: ['src/**/*.ts', 'app/**/*.tsx'],
      },
    ]);
  });
});

describe('parsePrincipleDoc', () => {
  it('extracts structured rules, directives, placeholders, and flags invalid regexes', () => {
    const raw = `---
principle: design
updated: 2026-12-24
forbid_patterns:
  - id: good-rule
    pattern: 'color:\\s*#fff'
    severity: medium
    message: 'Use color token'
  - id: bad-rule
    pattern: '[unclosed('
forbid_deps:
  - name: moment
    severity: medium
required_files:
  - README.md
---

# DESIGN.md

- **NEVER** use raw hex colors in components.
- **MUST** reuse design tokens.
- [TODO: Add spacing scale.]
\`\`\`md
- NEVER match inside code fences.
\`\`\`
`;
    const doc = parsePrincipleDoc('design', 'docs/DESIGN.md', raw);
    expect(doc.forbidPatterns).toHaveLength(1);
    expect(doc.forbidPatterns[0]?.id).toBe('good-rule');
    expect(doc.warnings).toHaveLength(1);
    expect(doc.warnings[0]).toContain('invalid regex');
    expect(doc.forbidDeps).toHaveLength(1);
    expect(doc.forbidDeps[0]?.name).toBe('moment');
    expect(doc.requiredFiles[0]?.path).toBe('README.md');
    expect(doc.directives).toHaveLength(2);
    expect(doc.directives[0]?.kind).toBe('never');
    expect(doc.directives[1]?.kind).toBe('must');
    expect(doc.placeholders).toHaveLength(1);
  });

  it('counts CJK prose reasonably for global developer docs', () => {
    const raw = `# 产品原则\n\n我们的核心目标是让全球开发者和人工智能代理共享同一套清晰的产品设计安全边界，避免随意发挥。`;
    const doc = parsePrincipleDoc('product', 'docs/PRODUCT.md', raw);
    expect(doc.wordCount).toBeGreaterThanOrEqual(20);
  });
});
