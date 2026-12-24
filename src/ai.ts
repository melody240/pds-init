import type {
  AiReviewResult,
  DiffResult,
  Finding,
  ParsedPrincipleDoc,
  PrincipleKind,
  Severity,
} from './types.js';

export interface AiConfig {
  provider: 'anthropic' | 'openai';
  apiKey: string;
  baseUrl: string;
  model: string;
}

const VALID_SEVERITIES = new Set<Severity>(['critical', 'high', 'medium', 'low']);
const VALID_PRINCIPLES = new Set<PrincipleKind>(['product', 'design', 'security']);

const MAX_DOC_CHARS = 12_000;
const MAX_DIFF_CHARS = 32_000;

export function resolveAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig | undefined {
  const preferred = env.PDS_AI_PROVIDER?.toLowerCase();
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  const openaiKey = env.OPENAI_API_KEY?.trim();

  if (preferred === 'openai' && openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      baseUrl: (env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      model: env.PDS_AI_MODEL?.trim() || 'gpt-4o-mini',
    };
  }
  if (preferred === 'anthropic' && anthropicKey) {
    return {
      provider: 'anthropic',
      apiKey: anthropicKey,
      baseUrl: (env.ANTHROPIC_BASE_URL?.trim() || 'https://api.anthropic.com').replace(/\/+$/, ''),
      model: env.PDS_AI_MODEL?.trim() || 'claude-sonnet-4-20250514',
    };
  }

  if (anthropicKey) {
    return {
      provider: 'anthropic',
      apiKey: anthropicKey,
      baseUrl: (env.ANTHROPIC_BASE_URL?.trim() || 'https://api.anthropic.com').replace(/\/+$/, ''),
      model: env.PDS_AI_MODEL?.trim() || 'claude-sonnet-4-20250514',
    };
  }

  if (openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      baseUrl: (env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      model: env.PDS_AI_MODEL?.trim() || 'gpt-4o-mini',
    };
  }

  return undefined;
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n... [truncated ${text.length - limit} chars]`;
}

export function buildAiPrompt(docs: ParsedPrincipleDoc[], diff: DiffResult): {
  system: string;
  user: string;
} {
  const system = [
    'You are a strict, pragmatic code review engine verifying a git diff against a repository\'s three principle documents: PRODUCT.md, DESIGN.md, and SECURITY.md.',
    'Focus ONLY on genuine violations of the documented principles or serious bugs introduced by the diff.',
    'Do NOT invent nitpicks or over-engineer beyond the stated threat model in SECURITY.md.',
    'Return ONLY valid JSON with this exact shape:',
    '{"summary":"one concise sentence","violations":[{"file":"path","line":12,"severity":"critical|high|medium|low","principle":"product|design|security","rule":"short-rule-id","message":"why it violates the principle","suggestion":"concrete fix"}]}',
    'If there are no violations, return {"summary":"Diff aligns with documented principles.","violations":[]}.',
  ].join('\n');

  const docSection = docs
    .filter((d) => d.exists)
    .map((d) => `=== ${d.relativePath} ===\n${truncate(d.raw, MAX_DOC_CHARS)}`)
    .join('\n\n');

  const user = [
    '## Principle Documents',
    docSection || '(No principle docs found.)',
    '',
    `## Git Diff (${diff.source})`,
    truncate(diff.raw, MAX_DIFF_CHARS),
  ].join('\n');

  return { system, user };
}

export function parseAiJsonResponse(text: string, providerLabel: string): {
  summary: string;
  findings: Finding[];
} {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonCandidate = fenced?.[1]?.trim() ?? trimmed;
  const start = jsonCandidate.indexOf('{');
  const end = jsonCandidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI response did not contain a valid JSON object.');
  }

  const parsed = JSON.parse(jsonCandidate.slice(start, end + 1)) as {
    summary?: unknown;
    violations?: unknown;
  };

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim()
      : 'AI semantic review completed.';

  const findings: Finding[] = [];
  if (Array.isArray(parsed.violations)) {
    for (const item of parsed.violations) {
      if (!item || typeof item !== 'object') continue;
      const v = item as Record<string, unknown>;
      const severity: Severity =
        typeof v.severity === 'string' && VALID_SEVERITIES.has(v.severity as Severity)
          ? (v.severity as Severity)
          : 'medium';
      const principle: PrincipleKind =
        typeof v.principle === 'string' && VALID_PRINCIPLES.has(v.principle as PrincipleKind)
          ? (v.principle as PrincipleKind)
          : 'product';
      const message = typeof v.message === 'string' ? v.message.trim() : '';
      if (!message) continue;
      const ruleId =
        typeof v.rule === 'string' && v.rule.trim()
          ? `ai-${v.rule.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`
          : `ai-${principle}-violation`;
      findings.push({
        id: ruleId,
        severity,
        principle,
        engine: 'ai',
        file: typeof v.file === 'string' && v.file.trim() ? v.file.trim() : 'diff',
        line: typeof v.line === 'number' && Number.isFinite(v.line) ? Math.max(1, Math.floor(v.line)) : undefined,
        message,
        suggestion: typeof v.suggestion === 'string' && v.suggestion.trim() ? v.suggestion.trim() : undefined,
        source: providerLabel,
      });
    }
  }

  return { summary, findings };
}

export async function runAiReview(
  docs: ParsedPrincipleDoc[],
  diff: DiffResult,
  config: AiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ review: AiReviewResult; findings: Finding[] }> {
  if (!diff.raw.trim()) {
    return {
      review: {
        enabled: true,
        provider: config.provider,
        model: config.model,
        summary: 'Empty diff — AI review skipped.',
        findingsCount: 0,
        skippedReason: 'empty diff',
      },
      findings: [],
    };
  }

  const { system, user } = buildAiPrompt(docs, diff);
  const providerLabel = `${config.provider}:${config.model}`;

  try {
    let rawText = '';

    if (config.provider === 'anthropic') {
      const url = `${config.baseUrl}/v1/messages`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 2048,
          temperature: 0,
          system,
          messages: [{ role: 'user', content: user }],
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Anthropic API returned ${res.status}: ${body.slice(0, 240)}`);
      }
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      rawText = (data.content ?? [])
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('\n');
    } else {
      const url = `${config.baseUrl}/chat/completions`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenAI-compatible API returned ${res.status}: ${body.slice(0, 240)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawText = data.choices?.[0]?.message?.content ?? '';
    }

    const parsed = parseAiJsonResponse(rawText, providerLabel);
    return {
      review: {
        enabled: true,
        provider: config.provider,
        model: config.model,
        summary: parsed.summary,
        findingsCount: parsed.findings.length,
      },
      findings: parsed.findings,
    };
  } catch (err) {
    return {
      review: {
        enabled: true,
        provider: config.provider,
        model: config.model,
        findingsCount: 0,
        error: err instanceof Error ? err.message : String(err),
      },
      findings: [],
    };
  }
}
