import { pickInningsHighlights, validateSummaryLines } from '@krikbuzz/shared';

/**
 * Innings summary service (G2):
 * Code picks 3 factual highlights, the LLM optionally rewords them,
 * a numeric guard rejects any hallucinated number, and templates are the fallback.
 */
export function createSummaryService({ pool, llmClient }) {
  async function generateAndStore(matchId, cycle, inningsNum, state) {
    const inn = state.innings?.[inningsNum];
    if (!inn) return null;

    const highlights = pickInningsHighlights(inn, state.teams);
    let lines = highlights.map((h) => h.value);
    let source = 'template';

    if (llmClient?.isConfigured) {
      try {
        const raw = await llmClient.completeJson({
          system:
            'Rewrite each cricket innings highlight into one concise, factual sentence. Keep every number identical and never add new numbers. Reply strictly as JSON: {"lines": [string, string, string]}.',
          prompt: JSON.stringify({ highlights: lines }),
        });
        if (raw && validateSummaryLines(raw.lines, highlights)) {
          lines = raw.lines;
          source = 'llm';
        }
      } catch {
        // Fallback to template highlights
      }
    }

    await pool.query(
      `INSERT INTO innings_summaries (match_id, cycle, innings, lines, source)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (match_id, cycle, innings) DO UPDATE
       SET lines = EXCLUDED.lines, source = EXCLUDED.source, created_at = now()`,
      [matchId, cycle, inningsNum, JSON.stringify(lines), source]
    );

    return { innings: inningsNum, lines, source };
  }

  return { generateAndStore };
}
