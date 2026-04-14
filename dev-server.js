const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const PORT = 3000;
try { fs.readFileSync('.env','utf8').split('\n').forEach(l=>{const[k,...v]=l.split('=');if(k&&v.length)process.env[k.trim()]=v.join('=').trim().replace(/^["']|["']$/g,'');}); console.log('✓ .env loaded'); } catch(e){}

function proxyReq(url, opts, body) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const r = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: opts.method||'GET', headers: { ...(opts.headers||{}), ...(body?{'Content-Length':Buffer.byteLength(body)}:{}) } }, res => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>resolve({status:res.statusCode,body:d})); });
    r.on('error', e => resolve({ status: 500, body: JSON.stringify({ error: { message: e.message } }) }));
    if (body) r.write(body);
    r.end();
  });
}

async function routeAPI(url, method, body, res) {
  const cors = {'Content-Type':'application/json','Access-Control-Allow-Origin':'*'};
  const parsed = body ? JSON.parse(body) : {};
  const SB = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_ANON_KEY;
  const sbH = { 'apikey': KEY||'', 'Authorization': `Bearer ${KEY||''}`, 'Content-Type': 'application/json' };

  // AI chat
  if (url.startsWith('/api/chat') && method==='POST') {
    const { provider, messages, systemPrompt, apiKey: ck } = parsed;
    const key = { groq: process.env.GROQ_API_KEY||ck, gemini: process.env.GEMINI_API_KEY||ck, openrouter: process.env.OPENROUTER_API_KEY||ck }[provider] || ck;
    if (!key) { res.writeHead(400,cors); res.end(JSON.stringify({error:{message:'No key'}})); return; }
    let apiUrl, apiBody, apiHeaders = {'Content-Type':'application/json','Authorization':`Bearer ${key}`};
    if (provider==='groq') { apiUrl='https://api.groq.com/openai/v1/chat/completions'; apiBody=JSON.stringify({model:'llama-3.3-70b-versatile',messages:[{role:'system',content:systemPrompt},...messages],max_tokens:900,temperature:0.75}); }
    else if (provider==='gemini') { apiUrl=`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`; apiBody=JSON.stringify({contents:messages.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),systemInstruction:{parts:[{text:systemPrompt}]},generationConfig:{maxOutputTokens:900}}); apiHeaders={'Content-Type':'application/json'}; }
    else if (provider==='openrouter') { apiUrl='https://openrouter.ai/api/v1/chat/completions'; apiBody=JSON.stringify({model:'meta-llama/llama-3.3-70b-instruct:free',messages:[{role:'system',content:systemPrompt},...messages],max_tokens:900}); apiHeaders={...apiHeaders,'HTTP-Referer':'http://localhost:3000','X-Title':'FitnessApp'}; }
    const r = await proxyReq(apiUrl, {method:'POST',headers:apiHeaders}, apiBody);
    res.writeHead(200,cors); res.end(r.body); return;
  }

  // Auth
  if (url.startsWith('/api/auth') && method==='POST') {
    if (!SB||!KEY) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Supabase not configured'})); return; }
    const { action, username, password, displayName } = parsed;
    if (action==='register') {
      const chk = await proxyReq(`${SB}/rest/v1/profiles?username=eq.${encodeURIComponent(username.toLowerCase())}&select=id`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const exists = JSON.parse(chk.body||'[]');
      if (exists?.length) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Username taken'})); return; }
      const allU = await proxyReq(`${SB}/rest/v1/profiles?select=id`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const isFirst = !JSON.parse(allU.body||'[]')?.length;
      const hash = Buffer.from(password+(process.env.SALT||'fit_salt_2024')).toString('base64');
      const uid = 'u_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
      const r = await proxyReq(`${SB}/rest/v1/profiles`,{method:'POST',headers:{...sbH,'Prefer':'resolution=merge-duplicates,return=representation'}},JSON.stringify({id:uid,username:username.toLowerCase(),display_name:displayName||username,password_hash:hash,role:isFirst?'owner':'member',is_banned:false,created_at:new Date().toISOString()}));
      const u = JSON.parse(r.body||'null'); const user = Array.isArray(u)?u[0]:u;
      if (!user||user?.code) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:user?.message||'Register failed'})); return; }
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true,user:{...user,password_hash:undefined}})); return;
    }
    if (action==='login') {
      const hash = Buffer.from(password+(process.env.SALT||'fit_salt_2024')).toString('base64');
      const r = await proxyReq(`${SB}/rest/v1/profiles?username=eq.${encodeURIComponent(username.toLowerCase())}&select=*`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const rows = JSON.parse(r.body||'[]'); const user = rows?.[0];
      if (!user) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'User not found'})); return; }
      if (user.password_hash!==hash) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Wrong password'})); return; }
      if (user.is_banned) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Account banned'})); return; }
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true,user:{...user,password_hash:undefined}})); return;
    }
    res.writeHead(400,cors); res.end(JSON.stringify({ok:false,error:'Unknown action'})); return;
  }

  // Admin
  if (url.startsWith('/api/admin') && method==='POST') {
    if (!SB||!KEY) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Supabase not configured'})); return; }
    const { action, requesterId, targetId, role } = parsed;
    const reqR = await proxyReq(`${SB}/rest/v1/profiles?id=eq.${encodeURIComponent(requesterId)}&select=role,is_banned`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
    const requester = JSON.parse(reqR.body||'[]')?.[0];
    if (!requester||requester.is_banned) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Unauthorized'})); return; }
    const isOwner=requester.role==='owner', isAdmin=requester.role==='admin'||isOwner;
    if (action==='listUsers') {
      const r = await proxyReq(`${SB}/rest/v1/profiles?select=id,username,display_name,role,is_banned,created_at&order=created_at.asc`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const users = JSON.parse(r.body||'[]');
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true,users:users.map(u=>({...u,password_hash:undefined}))})); return;
    }
    if (action==='banUser'||action==='unbanUser') {
      if (!isAdmin) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Admins only'})); return; }
      await proxyReq(`${SB}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}`,{method:'PATCH',headers:{...sbH,'Prefer':'return=minimal'}},JSON.stringify({is_banned:action==='banUser'}));
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true})); return;
    }
    if (action==='setRole') {
      if (!isOwner) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,error:'Owner only'})); return; }
      await proxyReq(`${SB}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}`,{method:'PATCH',headers:{...sbH,'Prefer':'return=minimal'}},JSON.stringify({role}));
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true})); return;
    }
    res.writeHead(400,cors); res.end(JSON.stringify({ok:false,error:'Unknown action'})); return;
  }

  // Data
  if (url.startsWith('/api/data')) {
    if (!SB||!KEY) { res.writeHead(200,cors); res.end(JSON.stringify({ok:true,data:null,offline:true})); return; }
    const uid = (new URL('http://x'+url)).searchParams.get('user') || parsed.user;
    if (method==='GET') {
      const r = await proxyReq(`${SB}/rest/v1/fitness_data?user_id=eq.${encodeURIComponent(uid)}&select=payload`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const rows = JSON.parse(r.body||'[]');
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true,data:rows?.[0]?.payload||null})); return;
    }
    if (method==='POST') {
      await proxyReq(`${SB}/rest/v1/fitness_data`,{method:'POST',headers:{...sbH,'Prefer':'resolution=merge-duplicates,return=minimal'}},JSON.stringify({user_id:uid,payload:parsed.payload,updated_at:new Date().toISOString()}));
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true})); return;
    }
  }

  // Settings - FIXED
  if (url.startsWith('/api/settings')) {
    if (!SB||!KEY) { res.writeHead(200,cors); res.end(JSON.stringify({ok:false,offline:true})); return; }
    const uid = (new URL('http://x'+url)).searchParams.get('user') || parsed.user;
    if (method==='GET') {
      const r = await proxyReq(`${SB}/rest/v1/fitness_settings?user_id=eq.${encodeURIComponent(uid)}&select=settings`,{method:'GET',headers:{...sbH,'Prefer':'return=representation'}});
      const rows = JSON.parse(r.body||'[]');
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true,settings:rows?.[0]?.settings||null})); return;
    }
    if (method==='POST') {
      const r = await proxyReq(`${SB}/rest/v1/fitness_settings`,{method:'POST',headers:{...sbH,'Prefer':'resolution=merge-duplicates,return=minimal'}},JSON.stringify({user_id:uid,settings:parsed.settings,updated_at:new Date().toISOString()}));
      res.writeHead(200,cors); res.end(JSON.stringify({ok:true})); return;
    }
  }

  res.writeHead(404,cors); res.end('Not found');
}

const server = http.createServer((req,res)=>{
  const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
  if(req.method==='OPTIONS'){res.writeHead(204,cors);res.end();return;}
  let body=''; req.on('data',c=>body+=c);
  req.on('end',async()=>{
    const url=req.url.split('?')[0]+(req.url.includes('?')?'?'+req.url.split('?')[1]:'');
    if(req.url.startsWith('/api/')){ await routeAPI(req.url, req.method, body||null, res); return; }
    let fp = req.url==='/'?'/public/index.html':'/public'+req.url;
    fp=path.join(__dirname,fp);
    fs.readFile(fp,(err,c)=>{
      if(err){res.writeHead(404);res.end('Not found');return;}
      const mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.json':'application/json'};
      res.writeHead(200,{'Content-Type':mime[path.extname(fp)]||'text/plain',...cors});
      res.end(c);
    });
  });
});

server.listen(PORT,'0.0.0.0',()=>{
  const nets=require('os').networkInterfaces(); let ip='YOUR_IP';
  for(const n of Object.values(nets))for(const i of n)if(i.family==='IPv4'&&!i.internal)ip=i.address;
  console.log(`\n╔════════════════════════════════════╗`);
  console.log(`║   FITNESS APP — DEV SERVER         ║`);
  console.log(`╠════════════════════════════════════╣`);
  console.log(`║  Browser: http://localhost:${PORT}      ║`);
  console.log(`║  Phone:   http://${ip}:${PORT}    ║`);
  console.log(`╚════════════════════════════════════╝\n`);
  if(!process.env.SUPABASE_URL) console.log('  ⚠  No .env found — create one from .env.example\n');
});
