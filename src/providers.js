// Bring-your-own-key provider adapters.
//
// The browser calls the provider directly with the user's own key —
// SiteForge has no server and never sees the key. Keys live only in
// localStorage (see app.js) and are sent only to the chosen provider.
//
// Three wire shapes cover everything:
//   - OpenAI-compatible (OpenAI, Groq, OpenRouter, Ollama, custom)
//   - Anthropic Messages (needs the direct-browser-access header)
//   - Google Gemini generateContent (x-goog-api-key header)

export const PROVIDERS = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyRequired: true,
    keyPlaceholder: 'sk-...',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'],
    hint: 'Your key is sent only to api.openai.com.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyRequired: true,
    keyPlaceholder: 'sk-ant-...',
    defaultModel: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'],
    hint: 'Uses Anthropic’s direct-browser-access header so the call works from this page. Key goes only to api.anthropic.com.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyRequired: true,
    keyPlaceholder: 'AIza...',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    hint: 'Your key is sent only to generativelanguage.googleapis.com.',
  },
  groq: {
    id: 'groq',
    label: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyRequired: true,
    keyPlaceholder: 'gsk_...',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    hint: 'Fast open-model inference. Key goes only to api.groq.com.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyRequired: true,
    keyPlaceholder: 'sk-or-...',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: ['anthropic/claude-sonnet-4', 'openai/gpt-4o-mini', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat'],
    hint: 'One key, many providers. Type any OpenRouter model id.',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (local, no key)',
    kind: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    keyRequired: false,
    keyPlaceholder: 'not needed',
    defaultModel: 'llama3.1',
    models: ['llama3.1', 'qwen2.5-coder:7b', 'deepseek-r1:8b'],
    hint: 'Runs on your machine. If the browser cannot connect, start Ollama with OLLAMA_ORIGINS="*" ollama serve.',
  },
  custom: {
    id: 'custom',
    label: 'Custom (OpenAI-compatible)',
    kind: 'openai',
    baseUrl: '',
    keyRequired: false,
    keyPlaceholder: 'optional',
    defaultModel: '',
    models: [],
    hint: 'Any endpoint exposing POST /chat/completions. Paste its base URL (e.g. https://api.example.com/v1).',
  },
};

function trimSlash(url) {
  return String(url ?? '').replace(/\/+$/, '');
}

function providerError(status, bodyText) {
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = j.error?.message ?? j.message ?? j.error ?? '';
  } catch {
    detail = bodyText;
  }
  return new Error(`Provider error ${status}${detail ? `: ${String(detail).slice(0, 300)}` : ''}`);
}

function joinText(parts) {
  return (parts ?? [])
    .map((p) => (typeof p === 'string' ? p : p.text ?? p.content ?? ''))
    .join('');
}

async function callOpenAIStyle(provider, { apiKey, model, baseUrl, system, messages, signal, fetchImpl }) {
  const base = trimSlash(baseUrl || provider.baseUrl);
  if (!base) throw new Error('Set the provider base URL in AI settings.');
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetchImpl(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  if (!res.ok) throw providerError(res.status, await res.text());
  const json = await res.json();
  const content = json.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : joinText(content);
}

async function callAnthropic(provider, { apiKey, model, baseUrl, system, messages, signal, fetchImpl }) {
  const base = trimSlash(baseUrl || provider.baseUrl);
  const res = await fetchImpl(`${base}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      // Required for browser-origin calls to api.anthropic.com.
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    signal,
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      system,
      messages: messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    }),
  });
  if (!res.ok) throw providerError(res.status, await res.text());
  const json = await res.json();
  return joinText((json.content ?? []).filter((b) => b.type === 'text'));
}

async function callGemini(provider, { apiKey, model, baseUrl, system, messages, signal, fetchImpl }) {
  const base = trimSlash(baseUrl || provider.baseUrl);
  const res = await fetchImpl(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: { temperature: 0.7 },
    }),
  });
  if (!res.ok) throw providerError(res.status, await res.text());
  const json = await res.json();
  return joinText(json.candidates?.[0]?.content?.parts);
}

/**
 * One chat completion against the chosen provider.
 * messages: [{ role: 'user'|'assistant', content }] (system passed separately)
 * Throws Error with a user-facing message on any failure.
 */
export async function chatComplete({
  providerId,
  apiKey = '',
  model = '',
  baseUrl = '',
  system,
  messages,
  signal,
  fetchImpl = fetch,
}) {
  const provider = PROVIDERS[providerId] ?? PROVIDERS.custom;
  const key = String(apiKey ?? '').trim();
  if (provider.keyRequired && !key) {
    throw new Error('Add your API key in AI settings first — it never leaves this browser except to the provider you choose.');
  }
  const chosenModel = String(model ?? '').trim() || provider.defaultModel;
  if (!chosenModel) throw new Error('Type a model name in AI settings.');

  const args = { apiKey: key, model: chosenModel, baseUrl, system, messages, signal, fetchImpl };
  try {
    if (provider.kind === 'anthropic') return await callAnthropic(provider, args);
    if (provider.kind === 'gemini') return await callGemini(provider, args);
    return await callOpenAIStyle(provider, args);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (err instanceof TypeError) {
      throw new Error(
        `Could not reach ${provider.label}. Check the base URL and your connection — some providers also block browser calls (CORS). For Ollama, restart it with OLLAMA_ORIGINS="*" ollama serve.`,
      );
    }
    throw err;
  }
}
