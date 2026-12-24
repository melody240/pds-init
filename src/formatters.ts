import { createColors, type Colors } from './colors.js';
import type {
  CheckReport,
  DoctorReport,
  Finding,
  Severity,
} from './types.js';

function severityBadge(severity: Severity, c: Colors): string {
  switch (severity) {
    case 'critical':
      return c.bgRed(' CRIT ');
    case 'high':
      return c.red('HIGH  ');
    case 'medium':
      return c.yellow('MED   ');
    case 'low':
      return c.cyan('LOW   ');
  }
}

function severityEmoji(severity: Severity): string {
  switch (severity) {
    case 'critical':
      return '🚨 CRITICAL';
    case 'high':
      return '🔴 HIGH';
    case 'medium':
      return '🟡 MEDIUM';
    case 'low':
      return '🔵 LOW';
  }
}

function mdEscapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function formatCheckText(report: CheckReport, colorEnabled?: boolean): string {
  const c = createColors(colorEnabled);
  const lines: string[] = [];

  const statusText = report.ok
    ? c.bgGreen(' PASS ')
    : c.bgRed(' FAIL ');

  lines.push(`${statusText} ${c.bold('pds-init check')} ${c.dim(`· ${report.diffSource}`)}`);
  lines.push(
    c.dim(
      `Files: ${report.stats.filesChanged} (+${report.stats.additions}/-${report.stats.deletions})  ` +
        `Docs: ${report.stats.docsLoaded.length > 0 ? report.stats.docsLoaded.join(', ') : 'none'}  ` +
        `Rules: ${report.stats.customRulesCount} structured, ${report.stats.directivesCount} directives  ` +
        `Fail on: ${report.failOn}`,
    ),
  );
  lines.push('');

  if (report.warnings.length > 0) {
    for (const w of report.warnings) {
      lines.push(`${c.yellow('!')} ${c.dim(w)}`);
    }
    lines.push('');
  }

  if (report.findings.length === 0) {
    lines.push(`${c.green('✓')} No principle violations detected.`);
  } else {
    for (const f of report.findings) {
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      const engineTag = f.engine === 'ai' ? c.magenta(' [AI]') : '';
      lines.push(
        `${severityBadge(f.severity, c)} ${c.bold(loc)} ${c.dim(`[${f.principle}/${f.id}]`)}${engineTag}`,
      );
      lines.push(`       ${f.message}`);
      if (f.snippet) {
        lines.push(`       ${c.dim(`> ${f.snippet}`)}`);
      }
      if (f.suggestion) {
        lines.push(`       ${c.cyan('fix:')} ${f.suggestion}`);
      }
      lines.push('');
    }
  }

  if (report.aiReview.enabled) {
    if (report.aiReview.error) {
      lines.push(`${c.red('AI review error:')} ${report.aiReview.error}`);
    } else if (report.aiReview.summary) {
      lines.push(
        `${c.magenta('AI review')} ${c.dim(`(${report.aiReview.provider}:${report.aiReview.model})`)}: ${report.aiReview.summary}`,
      );
    }
  }

  lines.push(
    c.dim(
      `Summary: ${report.stats.critical} critical, ${report.stats.high} high, ${report.stats.medium} medium, ${report.stats.low} low (total ${report.stats.total})`,
    ),
  );

  return lines.join('\n');
}

export function formatCheckMarkdown(report: CheckReport): string {
  const headerStatus = report.ok ? '✅ Passed' : '❌ Failed';
  const lines: string[] = [
    '<!-- pds-init-report -->',
    `## ${headerStatus} — PDS Principles Check`,
    '',
    `> **Diff:** \`${report.diffSource}\` · **Files:** ${report.stats.filesChanged} (\`+${report.stats.additions}\` / \`-${report.stats.deletions}\`) · **Threshold:** \`${report.failOn}\``,
    '',
    `| Critical | High | Medium | Low | Total |`,
    `| :---: | :---: | :---: | :---: | :---: |`,
    `| ${report.stats.critical} | ${report.stats.high} | ${report.stats.medium} | ${report.stats.low} | ${report.stats.total} |`,
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No violations found against `PRODUCT.md`, `DESIGN.md`, `SECURITY.md`, or built-in security guardrails.');
  } else {
    lines.push('| Severity | Principle | Location | Finding | Suggested Fix |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const f of report.findings) {
      lines.push(formatFindingMarkdownRow(f));
    }
  }

  if (report.aiReview.enabled) {
    lines.push('');
    if (report.aiReview.error) {
      lines.push(`> **AI review error:** ${report.aiReview.error}`);
    } else if (report.aiReview.summary) {
      lines.push(
        `> **AI review** (\`${report.aiReview.provider}:${report.aiReview.model}\`): ${report.aiReview.summary}`,
      );
    }
  }

  lines.push('');
  lines.push('<details>');
  lines.push('<summary>Rule coverage & notes</summary>');
  lines.push('');
  lines.push(`- Principle docs loaded: ${report.stats.docsLoaded.length > 0 ? report.stats.docsLoaded.map((d) => `\`${d.toUpperCase()}.md\``).join(', ') : 'none'}`);
  lines.push(`- Custom frontmatter rules: **${report.stats.customRulesCount}**`);
  lines.push(`- Prose directives extracted: **${report.stats.directivesCount}**`);
  if (report.warnings.length > 0) {
    lines.push(`- Warnings:`);
    for (const w of report.warnings) {
      lines.push(`  - ${w}`);
    }
  }
  lines.push('');
  lines.push('</details>');

  return lines.join('\n');
}

function formatFindingMarkdownRow(f: Finding): string {
  const loc = f.line ? `\`${f.file}:${f.line}\`` : `\`${f.file}\``;
  const tag = f.engine === 'ai' ? ' *(AI)*' : '';
  const metaParts = [`\`${f.id}\``];
  if (f.snippet) {
    metaParts.push(`\`${mdEscapeCell(f.snippet.replace(/`/g, "'"))}\``);
  }
  const detail = `${mdEscapeCell(f.message)}<br><sub>${metaParts.join(' · ')}</sub>`;
  const fix = f.suggestion ? mdEscapeCell(f.suggestion) : '—';
  return `| ${severityEmoji(f.severity)} | \`${f.principle}\` | ${loc} | ${detail}${tag} | ${fix} |`;
}

export function formatCheckJson(report: CheckReport): string {
  return JSON.stringify(report, null, 2);
}

function scoreBar(score: number, maxScore: number, width = 16): string {
  const ratio = maxScore === 0 ? 0 : Math.max(0, Math.min(1, score / maxScore));
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
}

export function formatDoctorText(report: DoctorReport, colorEnabled?: boolean): string {
  const c = createColors(colorEnabled);
  const scoreColor =
    report.score >= 80 ? c.green : report.score >= 60 ? c.yellow : c.red;

  const lines: string[] = [
    `${c.bold('pds-init doctor')}  ${scoreColor(c.bold(`${report.score}/100`))} ${c.bold(`(${report.grade})`)}`,
    scoreColor(scoreBar(report.score, 100, 28)),
    '',
  ];

  for (const dim of report.dimensions) {
    const dimColor =
      dim.score / dim.maxScore >= 0.8
        ? c.green
        : dim.score / dim.maxScore >= 0.5
          ? c.yellow
          : c.red;
    lines.push(
      `  ${dim.label.padEnd(18)} ${dimColor(scoreBar(dim.score, dim.maxScore, 12))}  ${String(dim.score).padStart(2)}/${dim.maxScore}  ${c.dim(dim.summary)}`,
    );
  }

  lines.push('');
  lines.push(c.bold('Documents'));
  for (const d of report.docs) {
    if (!d.exists) {
      lines.push(`  ${c.red('✗')} ${d.path.padEnd(18)} ${c.red('missing')}`);
      continue;
    }
    const meta = [
      `${d.wordCount}w`,
      `${d.structuredRulesCount} rule${d.structuredRulesCount === 1 ? '' : 's'}`,
      d.placeholderCount > 0 ? `${d.placeholderCount} TODO` : 'no TODO',
      d.lastUpdated ? `updated ${d.lastUpdated}` : undefined,
      d.stale ? 'STALE' : undefined,
    ]
      .filter(Boolean)
      .join(' · ');
    const icon = d.stale || d.placeholderCount > 0 ? c.yellow('!') : c.green('✓');
    lines.push(`  ${icon} ${d.path.padEnd(18)} ${c.dim(meta)}`);
  }

  lines.push('');
  lines.push(c.bold('Agent Context Files'));
  for (const a of report.agentFiles) {
    if (!a.exists) {
      lines.push(`  ${c.dim('-')} ${a.file.padEnd(18)} ${c.dim('not present')}`);
    } else if (a.referencesAllDocs && a.hasMarkers) {
      lines.push(`  ${c.green('✓')} ${a.file.padEnd(18)} ${c.dim('linked (managed block)')}`);
    } else if (a.referencesAllDocs) {
      lines.push(`  ${c.green('✓')} ${a.file.padEnd(18)} ${c.dim('references all 3 docs')}`);
    } else {
      lines.push(
        `  ${c.yellow('!')} ${a.file.padEnd(18)} ${c.yellow(`missing: ${a.missingRefs.join(', ')}`)}`,
      );
    }
  }

  if (report.recommendations.length > 0) {
    lines.push('');
    lines.push(c.bold('Recommended Actions'));
    for (const rec of report.recommendations) {
      lines.push(`  ${c.cyan('→')} ${rec}`);
    }
  } else {
    lines.push('');
    lines.push(`${c.green('✓')} Your principle docs are healthy and wired for humans and AI agents.`);
  }

  return lines.join('\n');
}

export function formatDoctorMarkdown(report: DoctorReport): string {
  const lines: string[] = [
    `## PDS Principles Health: **${report.score}/100 (${report.grade})**`,
    '',
    '| Dimension | Score | Summary |',
    '| :--- | :---: | :--- |',
    ...report.dimensions.map(
      (d) => `| ${d.label} | ${d.score}/${d.maxScore} | ${mdEscapeCell(d.summary)} |`,
    ),
    '',
  ];

  if (report.recommendations.length > 0) {
    lines.push('### Recommended Actions');
    for (const rec of report.recommendations) {
      lines.push(`- ${rec}`);
    }
  }

  return lines.join('\n');
}

export function formatDoctorJson(report: DoctorReport): string {
  return JSON.stringify(report, null, 2);
}
