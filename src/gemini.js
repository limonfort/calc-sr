export class GeminiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export function friendlyError(err) {
  const s = err?.status;
  if (s === 429) return 'Gemini free-tier limit hit. Wait a minute and retry — if it keeps happening, the daily quota is used up (it resets at midnight Pacific). You can also switch to a lighter model in Settings.';
  if (s === 400 && /API key/i.test(err.message)) return 'Gemini rejected the API key. Check it in Settings.';
  if (s === 403) return 'This API key isn\'t allowed to use that model. Pick another model in Settings or check the key.';
  if (s === 404) return 'That model isn\'t available anymore. Pick another one in Settings.';
  if (s === 500 || s === 503) return 'Gemini is overloaded right now. Retry in a bit.';
  return err?.message || String(err);
}

// The model sometimes under-escapes LaTeX inside JSON, so "\frac" arrives as a
// form-feed + "rac", "\theta" as a tab + "heta", etc. Put the backslashes back.
function repair(str) {
  return str
    .replace(/\f/g, '\\f')
    .replace(/\t(?=[a-zA-Z])/g, '\\t')
    .replace(/\x08(?=[a-zA-Z])/g, '\\b')
    .replace(/\x0b(?=[a-zA-Z])/g, '\\v')
    .replace(/\r(?=[a-zA-Z])/g, '\\r')
    .replace(/\n(?=(?:eq|eq\b|abla|u\b|ot\b|otin|ewline|eg\b|leq|geq|mid|parallel|ormalsize)[^a-z]?)/g, '\\n');
}

function deepRepair(v) {
  if (typeof v === 'string') return repair(v);
  if (Array.isArray(v)) return v.map(deepRepair);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepRepair(x)]));
  return v;
}

export async function geminiJSON(model, { system, prompt, schema }) {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
  };
  const res = await window.api.generate(model, body);
  if (!res.ok) throw new GeminiError(res.error || 'Request failed', res.status);
  const cand = res.data?.candidates?.[0];
  if (!cand) {
    const why = res.data?.promptFeedback?.blockReason;
    throw new GeminiError(why ? `Gemini blocked the request (${why}).` : 'Gemini returned nothing.', 0);
  }
  const text = (cand.content?.parts || []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (cand.finishReason === 'MAX_TOKENS') throw new GeminiError('Gemini ran out of output tokens. Try fewer exercises per session.', 0);
  let json;
  try { json = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    try { json = JSON.parse(m?.[0] ?? ''); } catch { throw new GeminiError('Gemini returned malformed JSON. Retry.', 0); }
  }
  return deepRepair(json);
}

// Pick the newest stable "flash" model the key can use (best quality/quota balance on the free tier).
export async function listModels(key) {
  const res = await window.api.listModels(key);
  if (!res.ok) throw new GeminiError(res.error || 'Could not reach Gemini', res.status);
  return (res.data?.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => /^gemini-/.test(n) && !/(image|tts|audio|live|embedding|vision|robotics|computer-use|nano)/i.test(n));
}

export function pickModel(names) {
  const score = (n) => {
    const v = parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
    let s = v * 100;
    if (/flash/.test(n)) s += 1000;
    if (/lite/.test(n)) s -= 600;
    if (/preview|exp/.test(n)) s -= 50;
    if (/-latest$/.test(n)) s -= 20;
    if (/\d{3,}$/.test(n)) s -= 5; // dated snapshots
    return s;
  };
  return [...names].sort((a, b) => score(b) - score(a))[0] || 'gemini-2.5-flash';
}
