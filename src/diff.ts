import { execFileSync } from 'node:child_process';
import type { DiffFile, DiffHunk, DiffResult } from './types.js';

export interface DiffOptions {
  rootDir: string;
  staged?: boolean;
  base?: string;
  range?: string;
}

function runGit(rootDir: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function hasCommit(rootDir: string, rev: string): boolean {
  try {
    runGit(rootDir, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

export function parseUnifiedDiff(raw: string, source: string): DiffResult {
  const files: DiffFile[] = [];
  if (!raw.trim()) {
    return { source, raw, files, totalAdditions: 0, totalDeletions: 0 };
  }

  const lines = raw.split(/\r?\n/);
  let currentFile: DiffFile | undefined;
  let currentHunk: DiffHunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  let totalAdditions = 0;
  let totalDeletions = 0;

  const pushFile = () => {
    if (currentFile) {
      files.push(currentFile);
      currentFile = undefined;
      currentHunk = undefined;
    }
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      pushFile();
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      const oldPath = match?.[1];
      const newPath = match?.[2] ?? oldPath ?? 'unknown';
      currentFile = {
        path: newPath,
        oldPath: oldPath && oldPath !== newPath ? oldPath : undefined,
        status: 'modified',
        binary: false,
        hunks: [],
        additions: 0,
        deletions: 0,
      };
      continue;
    }

    if (!currentFile) continue;

    if (line.startsWith('new file mode ')) {
      currentFile.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      currentFile.status = 'deleted';
      continue;
    }
    if (line.startsWith('rename from ')) {
      currentFile.status = 'renamed';
      currentFile.oldPath = line.slice('rename from '.length).trim();
      continue;
    }
    if (line.startsWith('rename to ')) {
      currentFile.status = 'renamed';
      currentFile.path = line.slice('rename to '.length).trim();
      continue;
    }
    if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      currentFile.binary = true;
      continue;
    }
    if (line.startsWith('--- ') || line.startsWith('+++ ')) {
      if (line.startsWith('+++ b/')) {
        currentFile.path = line.slice('+++ b/'.length).trim();
      }
      continue;
    }
    if (line.startsWith('@@ ')) {
      const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (m) {
        oldLine = Number(m[1]);
        newLine = Number(m[3]);
        currentHunk = {
          oldStart: oldLine,
          oldCount: m[2] !== undefined ? Number(m[2]) : 1,
          newStart: newLine,
          newCount: m[4] !== undefined ? Number(m[4]) : 1,
          lines: [],
        };
        currentFile.hunks.push(currentHunk);
      }
      continue;
    }

    if (!currentHunk) continue;
    if (line.startsWith('\\ No newline at end of file')) continue;

    if (line.startsWith('+')) {
      currentHunk.lines.push({
        type: 'add',
        content: line.slice(1),
        newLine,
      });
      newLine++;
      currentFile.additions++;
      totalAdditions++;
    } else if (line.startsWith('-')) {
      currentHunk.lines.push({
        type: 'del',
        content: line.slice(1),
        oldLine,
      });
      oldLine++;
      currentFile.deletions++;
      totalDeletions++;
    } else if (line.startsWith(' ')) {
      currentHunk.lines.push({
        type: 'context',
        content: line.slice(1),
        oldLine,
        newLine,
      });
      oldLine++;
      newLine++;
    }
  }

  pushFile();
  return { source, raw, files, totalAdditions, totalDeletions };
}

export function getGitDiff(options: DiffOptions): DiffResult {
  const { rootDir, staged, base, range } = options;

  try {
    runGit(rootDir, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    throw new Error(
      `Not a git repository: ${rootDir}. Run inside a git repository or initialize git first.`,
    );
  }

  if (staged) {
    const raw = runGit(rootDir, ['diff', '--cached', '--no-color', '-M']);
    return parseUnifiedDiff(raw, 'staged (--staged)');
  }

  if (range) {
    const raw = runGit(rootDir, ['diff', '--no-color', '-M', range]);
    return parseUnifiedDiff(raw, `range (${range})`);
  }

  if (base) {
    try {
      const raw = runGit(rootDir, ['diff', '--no-color', '-M', `${base}...HEAD`]);
      return parseUnifiedDiff(raw, `base (${base}...HEAD)`);
    } catch {
      const raw = runGit(rootDir, ['diff', '--no-color', '-M', `${base}..HEAD`]);
      return parseUnifiedDiff(raw, `base (${base}..HEAD)`);
    }
  }

  // Default: working tree + staged changes against HEAD; if empty, fall back to HEAD~1..HEAD.
  if (hasCommit(rootDir, 'HEAD')) {
    const workingRaw = runGit(rootDir, ['diff', '--no-color', '-M', 'HEAD']);
    if (workingRaw.trim().length > 0) {
      return parseUnifiedDiff(workingRaw, 'working tree & staged (vs HEAD)');
    }
    if (hasCommit(rootDir, 'HEAD~1')) {
      const lastRaw = runGit(rootDir, ['diff', '--no-color', '-M', 'HEAD~1..HEAD']);
      return parseUnifiedDiff(lastRaw, 'last commit (HEAD~1..HEAD)');
    }
    return parseUnifiedDiff('', 'working tree (clean, single commit)');
  }

  const cachedRaw = runGit(rootDir, ['diff', '--cached', '--no-color', '-M']);
  const unstagedRaw = runGit(rootDir, ['diff', '--no-color', '-M']);
  const combined = [cachedRaw, unstagedRaw].filter((s) => s.trim().length > 0).join('\n');
  return parseUnifiedDiff(combined, 'working tree & staged (no HEAD yet)');
}
