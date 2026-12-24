import readline from 'node:readline/promises';
import type { InitAnswers, RepoScan } from './types.js';
import type { Colors } from './colors.js';

export async function promptInitAnswers(
  scan: RepoScan,
  colors: Colors,
): Promise<InitAnswers> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    console.log(
      `\n${colors.bold('Configure your three principle docs')} ${colors.dim('(press Enter to keep scanned default / TODO)')}\n`,
    );

    const ask = async (label: string, hint?: string): Promise<string | undefined> => {
      const promptText = hint
        ? `${colors.cyan('?')} ${colors.bold(label)} ${colors.dim(`(${hint})`)}\n  ${colors.dim('>')} `
        : `${colors.cyan('?')} ${colors.bold(label)}\n  ${colors.dim('>')} `;
      const answer = (await rl.question(promptText)).trim();
      return answer.length > 0 ? answer : undefined;
    };

    const projectGoal = await ask(
      '1/4 Product goal — what does this project do?',
      scan.description ? `default: ${scan.description.slice(0, 60)}` : '1 sentence',
    );
    const nonGoals = await ask(
      '2/4 Non-goals — what is explicitly out of scope?',
      'e.g. no multi-tenant auth, no plugin runtime',
    );
    const designAntiPatterns = await ask(
      scan.hasUI
        ? '3/4 Design aesthetic & forbidden UI patterns?'
        : '3/4 UX/DX ergonomics & forbidden patterns?',
      scan.hasUI
        ? 'e.g. clean minimal; no raw hex, no alert()'
        : 'e.g. concise CLI output; no silent errors',
    );
    const securityBoundaries = await ask(
      '4/4 Security red lines & threat model?',
      'e.g. never commit tokens; local-only CLI so no network auth needed',
    );

    console.log('');
    return {
      projectGoal,
      nonGoals,
      designAntiPatterns,
      securityBoundaries,
    };
  } finally {
    rl.close();
  }
}
