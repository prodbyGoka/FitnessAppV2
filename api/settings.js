// /api/settings.js — save/load user settings including API key
// FIX: uses proper upsert via POST with merge-duplicates preference
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const SB = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_ANON_KEY;
  if (!SB || !KEY) return res.json({ ok: false, error: 'Supabase not configured', offline: true });

  const userId = req.query.user || req.body?.user;
  if (!userId) return res.status(400).json({ ok: false, error: 'Missing user' });

  const base = `${SB}/rest/v1/fitness_settings`;

  if (req.method === 'GET') {
    const r = await fetch(`${base}?user_id=eq.${encodeURIComponent(userId)}&select=settings`, {
      headers: { 'apikey': KEY, 'Authorization': `Bearer ${KEY}`, 'Prefer': 'return=representation' }
    });
    const rows = await r.json();
    return res.json({ ok: true, settings: rows?.[0]?.settings || null });
  }

  if (req.method === 'POST') {
    const { settings } = req.body;
    // UPSERT: insert or update if user_id already exists
    const r = await fetch(base, {
      method: 'POST',
      headers: {
        'apikey': KEY,
        'Authorization': `Bearer ${KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates,return=minimal'  // this is the key fix
      },
      body: JSON.stringify({ user_id: userId, settings, updated_at: new Date().toISOString() })
    });

    if (!r.ok && r.status !== 204) {
      const err = await r.text();
      console.error('Settings save error:', r.status, err);
      return res.status(500).json({ ok: false, error: `Supabase error ${r.status}: ${err}` });
    }
    return res.json({ ok: true });
  }
}
