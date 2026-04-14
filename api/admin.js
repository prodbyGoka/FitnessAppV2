// /api/admin.js — admin and owner actions
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const SB = process.env.SUPABASE_URL;
  const KEY = process.env.SUPABASE_ANON_KEY;
  const h = { 'apikey': KEY, 'Authorization': `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Prefer': 'return=representation' };

  async function sb(path, method = 'GET', body = null) {
    const r = await fetch(`${SB}/rest/v1/${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }

  const { action, requesterId, targetId } = req.body || {};

  // Verify requester exists and has permission
  const reqRows = await sb(`profiles?id=eq.${encodeURIComponent(requesterId)}&select=role,is_banned`);
  const requester = reqRows?.[0];
  if (!requester || requester.is_banned) return res.json({ ok: false, error: 'Unauthorized' });

  const isOwner = requester.role === 'owner';
  const isAdmin = requester.role === 'admin' || isOwner;

  if (action === 'listUsers') {
    if (!isAdmin) return res.json({ ok: false, error: 'Admins only' });
    const users = await sb('profiles?select=id,username,display_name,role,is_banned,created_at&order=created_at.asc');
    return res.json({ ok: true, users: (users || []).map(u => ({ ...u, password_hash: undefined })) });
  }

  if (action === 'banUser') {
    if (!isAdmin) return res.json({ ok: false, error: 'Admins only' });
    // Admins can't ban owners
    const targetRows = await sb(`profiles?id=eq.${encodeURIComponent(targetId)}&select=role`);
    const target = targetRows?.[0];
    if (!target) return res.json({ ok: false, error: 'User not found' });
    if (target.role === 'owner') return res.json({ ok: false, error: 'Cannot ban the owner' });
    if (target.role === 'admin' && !isOwner) return res.json({ ok: false, error: 'Only owner can ban admins' });
    await sb(`profiles?id=eq.${encodeURIComponent(targetId)}`, 'PATCH', { is_banned: true });
    return res.json({ ok: true });
  }

  if (action === 'unbanUser') {
    if (!isAdmin) return res.json({ ok: false, error: 'Admins only' });
    await sb(`profiles?id=eq.${encodeURIComponent(targetId)}`, 'PATCH', { is_banned: false });
    return res.json({ ok: true });
  }

  if (action === 'setRole') {
    if (!isOwner) return res.json({ ok: false, error: 'Owner only' });
    const { role } = req.body;
    if (!['member', 'admin'].includes(role)) return res.json({ ok: false, error: 'Invalid role' });
    await sb(`profiles?id=eq.${encodeURIComponent(targetId)}`, 'PATCH', { role });
    return res.json({ ok: true });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
}
