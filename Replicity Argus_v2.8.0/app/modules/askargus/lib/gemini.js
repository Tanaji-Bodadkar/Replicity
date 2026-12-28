'use strict';
// One question to a Gemini model of Google (REST, models.generateContent). The answer comes back as the JSON of `schema`.
const base = () => process.env.ARGUS_GEMINI_URL || 'https://generativelanguage.googleapis.com';   // another address: tests
const TIMEOUT = 120000, RETRY_MS = [1000, 3000];
// Free keys wait behind others when a model is busy; the small one usually still answers at once.
const BUSY = 'Try again in a minute, or choose another model (Gemini 3.5 Flash-Lite is usually the quickest).';
const DECLINED = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'LANGUAGE']);
const TOO_LONG = 'This project holds more data than one question can carry. Ask about it with the questions that Argus answers on this PC (type "help").';

// What the service says about a request that it did not answer, in words that help.
function fault(status, error, model) {
  const e = error || {}, text = String(e.message || '').split('\n')[0].slice(0, 300), reasons = (Array.isArray(e.details) ? e.details : []).map(d => d && d.reason);
  if (status === 401 || reasons.includes('API_KEY_INVALID') || /api key (not valid|expired)/i.test(text)) return 'The Gemini API key was rejected. Check it in Settings.';
  if (status === 403) return `This Gemini API key is not allowed to use ${model}${text ? `: ${text}` : '.'}`;
  if (status === 404) return `Model ${model} is not available to this Gemini API key. Choose another model.`;
  if (status === 429) return `The limit of this Gemini API key is reached for ${model}. Free keys have small limits, and some models need a key with billing. Wait a minute, or choose another model.`;
  if (status === 400 && /token/i.test(text) && /exceed/i.test(text)) return TOO_LONG;
  if (status === 400) return `The request was rejected: ${text || 'no reason given'}`;
  if (status === 503) return `Google reports that ${model} is overloaded at the moment. ${BUSY}`;
  return `Gemini API error ${status}${text ? `: ${text}` : ''}`;
}

// messages: [{ role: 'user' | 'assistant', content }]; → { text, model, usage }
async function generate({ key, model, system, messages, schema }) {
  const body = JSON.stringify({
    systemInstruction: { parts: system.map(text => ({ text })) },
    contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    // The limit counts the tokens that the model thinks with, too.
    generationConfig: { maxOutputTokens: 32768, responseMimeType: 'application/json', responseJsonSchema: schema, thinkingConfig: { thinkingLevel: 'MEDIUM' } },
  });
  const signal = AbortSignal.timeout(TIMEOUT);
  let res, out;
  for (let k = 0; ; k++) {
    try {
      // The key goes in a header, never in the address: addresses end up in logs.
      res = await fetch(`${base()}/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal });
      out = await res.json().catch(() => null);
    } catch (e) {
      if (signal.aborted) throw new Error(`${model} did not answer within ${TIMEOUT / 60000} minutes, probably because it is busy. ${BUSY}`);
      if (k < RETRY_MS.length) { await new Promise(r => setTimeout(r, RETRY_MS[k])); continue; }
      throw new Error('Could not reach the Gemini API. Check the internet connection.');
    }
    if (res.status < 500 || k >= RETRY_MS.length) break;
    await new Promise(r => setTimeout(r, RETRY_MS[k]));
  }
  if (!res.ok) throw new Error(fault(res.status, out && out.error, model));
  const c = ((out && out.candidates) || [])[0], why = c && c.finishReason, blocked = out && out.promptFeedback && out.promptFeedback.blockReason;
  if (blocked || DECLINED.has(why)) throw new Error('Gemini declined to answer this question. Try rephrasing it.');
  if (why === 'MAX_TOKENS') throw new Error('The answer was cut off because it became too long. Try a narrower question.');
  const u = (out && out.usageMetadata) || null, cached = (u && u.cachedContentTokenCount) || 0;
  return {
    text: ((c && c.content && c.content.parts) || []).filter(p => p && typeof p.text === 'string' && !p.thought).map(p => p.text).join(''),
    done: why === 'STOP', why: why || 'no reason given', model: (out && out.modelVersion) || model,
    usage: u ? { input: (u.promptTokenCount || 0) - cached, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), cacheRead: cached } : null,
  };
}
module.exports = { generate };
