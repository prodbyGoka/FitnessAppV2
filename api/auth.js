// /api/auth.js — register, login, get profile
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const SB = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_ANON_KEY;
  const h = { 'apikey': KEY, 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Prefer': 'return=representation' };

  async function sb(path, method = 'GET', body = null) {
    const r = await fetch(`${SB}/rest/v1/${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }

  const { action, username, password, displayName } = req.body || {};

  if (action === 'register') {
    // Check username taken
    const existing = await sb(`profiles?username=eq.${encodeURIComponent(username.toLowerCase())}&select=id`);
    if (existing?.length) return res.json({ ok: false, error: 'Username already taken' });

    // Count total users — first user becomes owner
    const allUsers = await sb('profiles?select=id');
    const isFirst = !allUsers?.length;

    const hash = Buffer.from(password + process.env.SALT || 'fit_salt_2024').toString('base64');
    const userId = 'u_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

    const profile = await sb('profiles', 'POST', {
      id: userId,
      username: username.toLowerCase(),
      display_name: displayName || username,
      password_hash: hash,
      role: isFirst ? 'owner' : 'member',
      is_banned: false,
      created_at: new Date().toISOString()
    });

    if (profile?.error) return res.json({ ok: false, error: profile.error.message });
    const user = Array.isArray(profile) ? profile[0] : profile;
    return res.json({ ok: true, user: { ...user, password_hash: undefined } });
  }

  if (action === 'login') {
    const hash = Buffer.from(password + (process.env.SALT || 'fit_salt_2024')).toString('base64');
    const rows = await sb(`profiles?username=eq.${encodeURIComponent(username.toLowerCase())}&select=*`);
    const user = rows?.[0];
    if (!user) return res.json({ ok: false, error: 'User not found' });
    if (user.password_hash !== hash) return res.json({ ok: false, error: 'Wrong password' });
    if (user.is_banned) return res.json({ ok: false, error: 'This account has been banned' });
    return res.json({ ok: true, user: { ...user, password_hash: undefined } });
  }

  if (action === 'getProfile') {
    const { userId } = req.body;
    const rows = await sb(`profiles?id=eq.${encodeURIComponent(userId)}&select=*`);
    const user = rows?.[0];
    if (!user) return res.json({ ok: false, error: 'Not found' });
    return res.json({ ok: true, user: { ...user, password_hash: undefined } });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
}
