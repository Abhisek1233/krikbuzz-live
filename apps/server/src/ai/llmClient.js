/**
 * Provider-agnostic LLM client supporting Gemini REST API and Groq OpenAI-compatible API.
 * Enforces strict AbortController timeouts and returns null cleanly when unconfigured.
 */

export function createLlmClient(env) {
  const provider = env.LLM_PROVIDER;
  const apiKey = env.LLM_API_KEY?.trim() ?? '';
  const model = env.LLM_MODEL;
  const defaultTimeoutMs = env.LLM_TIMEOUT_MS ?? 2500;
  const isConfigured = provider !== 'none' && apiKey.length > 0;

  async function callProvider({ system, prompt, jsonMode = false, timeoutMs = defaultTimeoutMs }) {
    if (!isConfigured) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      if (provider === 'gemini') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const body = {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: jsonMode ? 0 : 0.4,
            maxOutputTokens: jsonMode ? 180 : 90,
            ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        };
        if (system) {
          body.systemInstruction = { parts: [{ text: system }] };
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const data = await res.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      }

      if (provider === 'groq') {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: jsonMode ? 0 : 0.4,
            max_tokens: jsonMode ? 180 : 90,
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
            messages: [
              ...(system ? [{ role: 'system', content: system }] : []),
              { role: 'user', content: prompt },
            ],
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
        const data = await res.json();
        return data.choices?.[0]?.message?.content ?? null;
      }

      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    provider,
    model,
    isConfigured,
    async completeText(opts) {
      return callProvider({ ...opts, jsonMode: false });
    },
    async completeJson(opts) {
      const text = await callProvider({ ...opts, jsonMode: true });
      if (!text) return null;
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return JSON.parse(cleaned);
    },
  };
}
