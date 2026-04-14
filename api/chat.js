// /api/chat.js
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();

  try {
    const { provider, messages, systemPrompt, apiKey: clientKey } = req.body;
    const key = { groq: process.env.GROQ_API_KEY || clientKey, gemini: process.env.GEMINI_API_KEY || clientKey, openrouter: process.env.OPENROUTER_API_KEY || clientKey }[provider] || clientKey;
    if (!key) return res.status(400).json({ error: { message: 'No API key configured' } });

    let response;
    if (provider === 'groq' || provider === 'openrouter') {
      const url = provider === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
      const model = provider === 'groq' ? 'llama-3.3-70b-versatile' : 'meta-llama/llama-3.3-70b-instruct:free';
      response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}`, ...(provider === 'openrouter' ? { 'HTTP-Referer': 'https://fitness-app.vercel.app', 'X-Title': 'Fitness App' } : {}) }, body: JSON.stringify({ model, messages: [{ role: 'system', content: systemPrompt }, ...messages], max_tokens: 900, temperature: 0.75 }) });
    } else if (provider === 'gemini') {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), systemInstruction: { parts: [{ text: systemPrompt }] }, generationConfig: { maxOutputTokens: 900, temperature: 0.75 } }) });
    } else return res.status(400).json({ error: { message: 'Unknown provider' } });

    return res.status(200).json(await response.json());
  } catch (e) { return res.status(500).json({ error: { message: e.message } }); }
}
