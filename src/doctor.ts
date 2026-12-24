import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadPrincipleDocs } from './rules.js';
import {
  AGENT_CONTEXT_FILES,
  MARKER_END,
  MARKER_START,
  PRINCIPLE_FILES,
  type DoctorAgentStatus,
  type DoctorDimension,
  type DoctorDocStatus,
  type DoctorReport,
} from './types.js';

function gitValue(rootDir: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

function isGitRepo(rootDir: string): boolean {
  return gitValue(rootDir, ['rev-parse', '--is-inside-work-tree']) === 'true';
}

function toGrade(score: number): DoctorReport['grade'] {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 65) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

export function runDoctor(rootDir: string, nowMs = Date.now()): DoctorReport {
  const absRoot = path.resolve(rootDir);
  const git = isGitRepo(absRoot);
  const parsedDocs = loadPrincipleDocs(absRoot);
  const recommendations: string[] = [];

  const docs: DoctorDocStatus[] = parsedDocs.map((doc) => {
    const absPath = path.join(absRoot, doc.relativePath);
    let lastCommitUnix: number | undefined;
    let lastCommitDate: string | undefined;
    let commitsSinceUpdate = 0;

    if (doc.exists) {
      if (git) {
        const tsRaw = gitValue(absRoot, ['log', '-1', '--format=%ct', '--', doc.relativePath]);
        if (tsRaw && /^\d+$/.test(tsRaw)) {
          lastCommitUnix = Number(tsRaw);
          lastCommitDate = new Date(lastCommitUnix * 1000).toISOString().slice(0, 10);
          const countRaw = gitValue(absRoot, [
            'rev-list',
            '--count',
            `--since=${lastCommitUnix + 1}`,
            'HEAD',
            '--',
            '.',
            ':(exclude)docs/PRODUCT.md',
            ':(exclude)docs/DESIGN.md',
            ':(exclude)docs/SECURITY.md',
          ]);
          if (countRaw && /^\d+$/.test(countRaw)) {
            commitsSinceUpdate = Number(countRaw);
          }
        }
      }
      if (!lastCommitUnix) {
        try {
          const stat = fs.statSync(absPath);
          lastCommitUnix = Math.floor(stat.mtimeMs / 1000);
          lastCommitDate = new Date(stat.mtimeMs).toISOString().slice(0, 10);
        } catch {
          // Ignore
        }
      }
    }

    const daysSinceUpdate =
      lastCommitUnix !== undefined
        ? Math.max(0, Math.floor((nowMs - lastCommitUnix * 1000) / (1000 * 60 * 60 * 24)))
        : undefined;

    const stale =
      doc.exists &&
      ((daysSinceUpdate !== undefined && daysSinceUpdate > 45 && commitsSinceUpdate >= 5) ||
        commitsSinceUpdate >= 20);

    const structuredRulesCount =
      doc.forbidPatterns.length +
      doc.protectedPaths.length +
      doc.requiredFiles.length +
      doc.forbidDeps.length;

    return {
      kind: doc.kind,
      path: doc.relativePath,
      exists: doc.exists,
      wordCount: doc.wordCount,
      placeholderCount: doc.placeholders.length,
      placeholders: doc.placeholders,
      structuredRulesCount,
      directivesCount: doc.directives.length,
      hasFrontmatter: Object.keys(doc.frontmatter).length > 0,
      lastUpdated: doc.updated ?? lastCommitDate,
      lastCommitDate,
      commitsSinceUpdate,
      daysSinceUpdate,
      stale,
      warnings: doc.warnings,
    };
  });

  const agentFiles: DoctorAgentStatus[] = AGENT_CONTEXT_FILES.map((file) => {
    const absPath = path.join(absRoot, file);
    if (!fs.existsSync(absPath)) {
      return {
        file,
        exists: false,
        hasMarkers: false,
        referencesAllDocs: false,
        missingRefs: Object.values(PRINCIPLE_FILES),
      };
    }
    const content = fs.readFileSync(absPath, 'utf8');
    const hasMarkers = content.includes(MARKER_START) && content.includes(MARKER_END);
    const missingRefs = Object.values(PRINCIPLE_FILES).filter((ref) => !content.includes(ref));
    return {
      file,
      exists: true,
      hasMarkers,
      referencesAllDocs: missingRefs.length === 0,
      missingRefs,
    };
  });

  // 1. Presence (30 pts): 10 per existing doc.
  const existingCount = docs.filter((d) => d.exists).length;
  const presenceScore = existingCount * 10;
  for (const d of docs) {
    if (!d.exists) {
      recommendations.push(`Missing \`${d.path}\` — run \`pds-init\` to generate it.`);
    }
  }

  // 2. Completeness & Placeholders (25 pts).
  // Fresh starter docs with several TODOs should land around grade C until customized.
  let completenessRaw = 0;
  for (const d of docs) {
    if (!d.exists) continue;
    let docPts = 0;
    if (d.wordCount >= 120) docPts = 25 / 3;
    else if (d.wordCount >= 60) docPts = 5.5;
    else if (d.wordCount >= 25) docPts = 3;

    docPts = Math.max(0, docPts - d.placeholderCount * 3.5);
    completenessRaw += docPts;

    if (d.placeholderCount > 0) {
      recommendations.push(
        `Replace ${d.placeholderCount} TODO placeholder(s) in \`${d.path}\` with project-specific decisions.`,
      );
    }
    if (d.wordCount < 60) {
      recommendations.push(
        `\`${d.path}\` looks thin (${d.wordCount} words) — add concrete boundaries and non-goals.`,
      );
    }
  }
  const completenessScore = Math.min(25, Math.round(completenessRaw));

  // 3. Structured Rules & Directives (15 pts).
  const totalStructured = docs.reduce((acc, d) => acc + d.structuredRulesCount, 0);
  const totalDirectives = docs.reduce((acc, d) => acc + d.directivesCount, 0);
  const frontmatterDocs = docs.filter((d) => d.exists && d.hasFrontmatter).length;
  let rulesScore = 0;
  rulesScore += Math.min(6, frontmatterDocs * 2);
  rulesScore += Math.min(5, totalStructured >= 4 ? 5 : totalStructured * 1.5);
  rulesScore += Math.min(4, totalDirectives >= 6 ? 4 : totalDirectives >= 3 ? 3 : totalDirectives);
  rulesScore = Math.min(15, Math.round(rulesScore));

  if (existingCount > 0 && totalStructured < 2) {
    recommendations.push(
      'Add machine-checkable frontmatter rules (`forbid_patterns`, `protected_paths`, `required_files`, or `forbid_deps`) so `pds-init check` enforces repo-specific boundaries.',
    );
  }
  for (const d of docs) {
    for (const w of d.warnings) {
      recommendations.push(`Rule warning: ${w}`);
    }
  }

  // 4. Agent Context Integration (15 pts).
  const existingAgents = agentFiles.filter((a) => a.exists);
  const properlyWired = agentFiles.filter((a) => a.exists && a.referencesAllDocs);
  const markerWired = agentFiles.filter((a) => a.exists && a.hasMarkers && a.referencesAllDocs);
  let agentsScore = 0;
  if (markerWired.length > 0) {
    agentsScore = properlyWired.length === existingAgents.length ? 15 : 11;
  } else if (properlyWired.length > 0) {
    agentsScore = 12;
  } else if (existingAgents.some((a) => a.missingRefs.length < 3)) {
    agentsScore = 6;
  }

  if (existingAgents.length === 0) {
    recommendations.push(
      'No `CLAUDE.md`, `AGENTS.md`, or `.cursorrules` found — run `pds-init` to inject principle references for AI agents.',
    );
  } else if (properlyWired.length < existingAgents.length) {
    for (const a of existingAgents.filter((x) => !x.referencesAllDocs)) {
      recommendations.push(
        `\`${a.file}\` is missing reference(s) to ${a.missingRefs.map((r) => `\`${r}\``).join(', ')} — run \`pds-init\` to update it safely.`,
      );
    }
  }

  // 5. Freshness & Drift (15 pts).
  let freshnessRaw = 0;
  for (const d of docs) {
    if (!d.exists) continue;
    if (!d.stale && d.commitsSinceUpdate < 10) freshnessRaw += 5;
    else if (!d.stale) freshnessRaw += 3.5;
    else if (d.commitsSinceUpdate < 35) freshnessRaw += 2;
    else freshnessRaw += 1;

    if (d.stale) {
      recommendations.push(
        `\`${d.path}\` may have drifted (${d.commitsSinceUpdate} code commit(s), ${d.daysSinceUpdate ?? '?'}d since last update). Review whether assumptions still match reality.`,
      );
    }
  }
  const freshnessScore = Math.min(15, Math.round(freshnessRaw));

  const dimensions: DoctorDimension[] = [
    {
      key: 'presence',
      label: 'Docs Present',
      score: presenceScore,
      maxScore: 30,
      summary: `${existingCount}/3 principle documents present`,
    },
    {
      key: 'completeness',
      label: 'Completeness',
      score: completenessScore,
      maxScore: 25,
      summary: `${docs.reduce((a, d) => a + d.placeholderCount, 0)} TODO placeholder(s) remaining`,
    },
    {
      key: 'rules',
      label: 'Executable Rules',
      score: rulesScore,
      maxScore: 15,
      summary: `${totalStructured} structured rule(s), ${totalDirectives} directive(s)`,
    },
    {
      key: 'agents',
      label: 'Agent Context',
      score: agentsScore,
      maxScore: 15,
      summary: `${properlyWired.length}/${existingAgents.length || 0} agent file(s) reference all docs`,
    },
    {
      key: 'freshness',
      label: 'Freshness & Drift',
      score: freshnessScore,
      maxScore: 15,
      summary: `${docs.filter((d) => d.stale).length} stale doc(s)`,
    },
  ];

  const score = Math.min(
    100,
    dimensions.reduce((acc, dim) => acc + dim.score, 0),
  );

  return {
    schemaVersion: 1,
    score,
    grade: toGrade(score),
    isGitRepo: git,
    dimensions,
    docs,
    agentFiles,
    recommendations,
  };
}
