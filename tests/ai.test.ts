import { describe, expect, it, vi } from 'vitest';
import { parseAiJsonResponse, resolveAiConfig, runAiReview } from '../src/ai.js';
import { parseUnifiedDiff } from '../src/diff.js';
import { parsePrincipleDoc } from '../src/rules.js';

describe('AI semantic review', () => {
  it('resolves provider config with preference and custom base URLs', () => {
    expect(resolveAiConfig({})).toBeUndefined();

    const anthropic = resolveAiConfig({
      ANTHROPIC_API_KEY: 'ant-key',
      ANTHROPIC_BASE_URL: 'https://proxy.example.com/',
    });
    expect(anthropic?.provider).toBe('anthropic');
    expect(anthropic?.baseUrl).toBe('https://proxy.example.com');

    const openaiPreferred = resolveAiConfig({
      ANTHROPIC_API_KEY: 'ant-key',
      OPENAI_API_KEY: 'oai-key',
      OPENAI_BASE_URL: 'https://openrouter.ai/api/v1/',
      PDS_AI_PROVIDER: 'openai',
      PDS_AI_MODEL: 'gpt-4.1',
    });
    expect(openaiPreferred).toEqual({
      provider: 'openai',
      apiKey: 'oai-key',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'gpt-4.1',
    });
  });

  it('parses fenced and raw JSON responses cleanly', () => {
    const fenced = `Here is my review:
\`\`\`json
{
  "summary": "Found one scope violation.",
  "violations": [
    {
      "file": "src/cli.ts",
      "line": 42,
      "severity": "medium",
      "principle": "product",
      "rule": "Unrequested Plugin System",
      "message": "Adds a plugin loader explicitly listed as a non-goal.",
      "suggestion": "Remove the plugin loader."
    }
  ]
}
\`\`\``;
    const parsed = parseAiJsonResponse(fenced, 'openai:gpt-4o-mini');
    expect(parsed.summary).toBe('Found one scope violation.');
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.findings[0]?.id).toBe('ai-unrequested-plugin-system');
    expect(parsed.findings[0]?.engine).toBe('ai');
  });

  it('calls OpenAI-compatible and Anthropic endpoints via fetch and handles errors gracefully', async () => {
    const doc = parsePrincipleDoc('product', 'docs/PRODUCT.md', '# PRODUCT\nNo telemetry.');
    const diff = parseUnifiedDiff(
      `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export {}\n+sendTelemetry()\n`,
      'staged',
    );

    const openaiFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Telemetry violates PRODUCT.md.',
                violations: [
                  {
                    file: 'src/a.ts',
                    line: 1,
                    severity: 'high',
                    principle: 'product',
                    rule: 'no-telemetry',
                    message: 'Diff introduces telemetry.',
                    suggestion: 'Remove sendTelemetry().',
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    const oaiOut = await runAiReview(
      [doc],
      diff,
      {
        provider: 'openai',
        apiKey: 'test',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-4o-mini',
      },
      openaiFetch as unknown as typeof fetch,
    );
    expect(openaiFetch).toHaveBeenCalledTimes(1);
    expect(oaiOut.review.error).toBeUndefined();
    expect(oaiOut.findings).toHaveLength(1);
    expect(oaiOut.findings[0]?.severity).toBe('high');

    const failFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    });
    const antOut = await runAiReview(
      [doc],
      diff,
      {
        provider: 'anthropic',
        apiKey: 'bad',
        baseUrl: 'https://api.anthropic.com',
        model: 'claude-sonnet-4-20250514',
      },
      failFetch as unknown as typeof fetch,
    );
    expect(antOut.review.error).toContain('401');
    expect(antOut.findings).toEqual([]);
  });
});
