// /api/data.js — fitness data sync
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const SB = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_ANON_KEY;
  if (!SB || !KEY) return res.json({ ok: true, data: null, offline: true });

  const h = { 'apikey': KEY, 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Prefer': 'resolution=merge-duplicates,return=minimal' };
  const userId = req.query.user || req.body?.user;
  if (!userId) return res.status(400).json({ ok: false, error: 'Missing user' });

  if (req.method === 'GET') {
    const r = await fetch(`${SB}/rest/v1/fitness_data?user_id=eq.${encodeURIComponent(userId)}&select=payload`, { headers: { ...h, 'Prefer': 'return=representation' } });
    const rows = await r.json();
    return res.json({ ok: true, data: rows?.[0]?.payload || null });
  }

  if (req.method === 'POST') {
    const r = await fetch(`${SB}/rest/v1/fitness_data`, { method: 'POST', headers: h, body: JSON.stringify({ user_id: userId, payload: req.body.payload, updated_at: new Date().toISOString() }) });
    return res.json({ ok: r.ok || r.status === 204 });
  }
}
