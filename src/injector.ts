import fs from 'node:fs';
import path from 'node:path';
import {
  AGENT_CONTEXT_FILES,
  DEFAULT_CREATED_AGENT_FILES,
  MARKER_END,
  MARKER_START,
  PRINCIPLE_FILES,
  type FileActionResult,
} from './types.js';

export function buildAgentContextBlock(): string {
  return [
    MARKER_START,
    '## Project Principles (PRODUCT / DESIGN / SECURITY)',
    '',
    'Before proposing architecture changes, writing code, or reviewing PRs, read the three living principle documents in this repository:',
    '',
    `- **Product**: \`${PRINCIPLE_FILES.product}\` — goals, non-goals, core user workflows, and scope boundaries.`,
    `- **Design**: \`${PRINCIPLE_FILES.design}\` — visual/UX craft standards, component conventions, and forbidden anti-patterns.`,
    `- **Security**: \`${PRINCIPLE_FILES.security}\` — real threat model, trust boundaries, explicit non-threats (do not over-engineer), and red lines.`,
    '',
    'Before opening a PR or finishing a task, run:',
    '',
    '```bash',
    'npx pds-init check',
    '```',
    '',
    'If your change intentionally shifts a product, design, or security assumption, update the matching doc in the same PR.',
    MARKER_END,
  ].join('\n');
}

export function applyMarkerBlock(
  existingContent: string,
  block: string,
): { status: 'updated' | 'unchanged' | 'error'; content: string; reason?: string } {
  const startIdx = existingContent.indexOf(MARKER_START);
  const endIdx = existingContent.indexOf(MARKER_END);

  if ((startIdx === -1) !== (endIdx === -1)) {
    return {
      status: 'error',
      content: existingContent,
      reason: `Malformed pds-init markers (found only ${startIdx !== -1 ? MARKER_START : MARKER_END}). Fix or remove the stray marker and re-run.`,
    };
  }

  if (startIdx !== -1 && endIdx !== -1) {
    if (endIdx < startIdx) {
      return {
        status: 'error',
        content: existingContent,
        reason: `Malformed pds-init markers (${MARKER_END} appears before ${MARKER_START}).`,
      };
    }
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + MARKER_END.length);
    const next = `${before}${block}${after}`;
    return {
      status: next === existingContent ? 'unchanged' : 'updated',
      content: next,
    };
  }

  const trimmed = existingContent.replace(/\s+$/, '');
  const next = trimmed.length === 0 ? `${block}\n` : `${trimmed}\n\n${block}\n`;
  return { status: 'updated', content: next };
}

export function buildNewAgentFileContent(fileName: string, block: string): string {
  if (fileName === 'CLAUDE.md') {
    return `# CLAUDE.md\n\nGuidance for Claude Code working in this repository.\n\n${block}\n`;
  }
  if (fileName === 'AGENTS.md') {
    return `# AGENTS.md\n\nShared instructions for AI coding agents working in this repository.\n\n${block}\n`;
  }
  return `${block}\n`;
}

export interface InjectOptions {
  rootDir: string;
  dryRun?: boolean;
}

export function injectAgentContextFiles(options: InjectOptions): FileActionResult[] {
  const absRoot = path.resolve(options.rootDir);
  const block = buildAgentContextBlock();
  const existing = AGENT_CONTEXT_FILES.filter((file) =>
    fs.existsSync(path.join(absRoot, file)),
  );
  const targets: readonly string[] =
    existing.length > 0 ? existing : DEFAULT_CREATED_AGENT_FILES;

  const results: FileActionResult[] = [];
  for (const relPath of targets) {
    const absPath = path.join(absRoot, relPath);
    if (!fs.existsSync(absPath)) {
      const content = buildNewAgentFileContent(relPath, block);
      if (!options.dryRun) {
        fs.writeFileSync(absPath, content, 'utf8');
      }
      results.push({ path: relPath, action: 'created', content });
      continue;
    }

    const current = fs.readFileSync(absPath, 'utf8');
    const merged = applyMarkerBlock(current, block);
    if (merged.status === 'error') {
      results.push({ path: relPath, action: 'error', reason: merged.reason });
      continue;
    }
    if (merged.status === 'unchanged') {
      results.push({ path: relPath, action: 'skipped', reason: 'Already up to date' });
      continue;
    }
    if (!options.dryRun) {
      fs.writeFileSync(absPath, merged.content, 'utf8');
    }
    results.push({ path: relPath, action: 'updated', content: merged.content });
  }

  return results;
}
