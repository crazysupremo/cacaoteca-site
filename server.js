// Servidor da Lary Cakes: entrega o site e guarda os dados no Turso.
// As chaves ficam só nas variáveis de ambiente (Render), nunca no GitHub.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createClient } from '@libsql/client';

const { TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SETUP_CODE, SESSION_SECRET } = process.env;
const PORT = Number(process.env.PORT) || 3000;

if (!TURSO_DATABASE_URL || !SETUP_CODE || !SESSION_SECRET) {
  console.error('Faltam variáveis: TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SETUP_CODE e SESSION_SECRET.');
  process.exit(1);
}
if (SETUP_CODE.length < 8) {
  console.error('SETUP_CODE tem de ter pelo menos 8 caracteres.');
  process.exit(1);
}

const db = createClient({ url: TURSO_DATABASE_URL, authToken: TURSO_AUTH_TOKEN });
await db.batch([
  'CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, updated_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY, lang TEXT, created_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS admins (email TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at TEXT NOT NULL)'
], 'write');
// Cada código de convite só pode criar uma conta: guardamos qual código criou cada conta.
try { await db.execute('ALTER TABLE admins ADD COLUMN code_hash TEXT'); } catch { /* a coluna já existe */ }

const page = await readFile(new URL('./public/index.html', import.meta.url));
// Só se entregam as fotos que existem na pasta public/photos (nomes simples, sem caminhos)
const PHOTOS = new Set((await readdir(new URL('./public/photos/', import.meta.url)).catch(() => [])).filter(f => /^[a-z]+-[a-z]+\.webp$/.test(f)));

// ---------- Segurança ----------
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const scrypt = (pw, salt) => new Promise((ok, fail) => crypto.scrypt(String(pw), salt, 64, (e, k) => (e ? fail(e) : ok(k))));
const sameBuf = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const adminCount = async () => Number((await db.execute('SELECT COUNT(*) AS n FROM admins')).rows[0].n);
const sign = s => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
// A sessão fica ligada à senha atual: mudar a senha ou remover a conta termina as sessões antigas.
const pwTag = hash => sha('pw:' + hash).toString('hex').slice(0, 16);
const makeToken = (email, hash) => { const p = Buffer.from(JSON.stringify({ e: email, h: pwTag(hash), x: Date.now() + 12 * 3600e3 })).toString('base64url'); return p + '.' + sign(p); };
async function validToken(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  const [p, sig] = t.split('.');
  if (!p || !sig || !sameBuf(Buffer.from(sig), Buffer.from(sign(p)))) return null;
  let o; try { o = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return null; }
  if (!(o.x > Date.now()) || typeof o.e !== 'string' || typeof o.h !== 'string') return null;
  const row = (await db.execute({ sql: 'SELECT hash FROM admins WHERE email = ?', args: [o.e] })).rows[0];
  return row && pwTag(row.hash) === o.h ? o.e : null;
}
// Limite de tentativas por IP
const hits = new Map();
function limited(req, key, max) {
  if (!req) return bump(key, max);
  // O primeiro valor do X-Forwarded-For pode ser inventado por quem faz o pedido; o último é o que o proxy acrescentou.
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
  return bump(key + ip, max);
}
function bump(k, max) {
  const now = Date.now(), h = hits.get(k);
  if (!h || now - h.t > 60e3) { hits.set(k, { n: 1, t: now }); return false; }
  return ++h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 60e3) hits.delete(k); }, 60e3).unref();

// ---------- Validação dos dados do site ----------
const STYLES = ['maracuja', 'ninho', 'prestigio', 'amendoim', 'brigadeiro', 'morango', 'limao', 'oreo', 'caramelo', 'pistache'];
const SHAPES = ['truffle', 'jar', 'panettone', 'bonbon', 'brownie', 'cupcake', 'cookie'];
const str = (v, n = 200) => String(v ?? '').slice(0, n);
const price = v => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1000 ? Math.round(v * 100) / 100 : null);
const link = v => { const s = str(v).trim(); return s === '' || /^https:\/\//.test(s) ? s : null; };
const t3 = (o, n = 200) => ({ pt: str(o?.pt, n).trim(), es: str(o?.es, n).trim(), en: str(o?.en, n).trim() });
const sid = (v, f) => str(v, 40).replace(/[^\w-]/g, '') || f;
function validate(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.cats) || d.cats.length > 20) return null;
  const c = d.contact || {}, ig = link(c.ig), fb = link(c.fb);
  if (ig == null || fb == null) return null;
  const cats = [];
  for (const [ci, k] of d.cats.entries()) {
    if (!k || typeof k !== 'object' || !Array.isArray(k.items) || k.items.length > 60) return null;
    const items = [];
    for (const [ii, it] of k.items.entries()) {
      const p = price(it?.price);
      if (p == null) return null;
      items.push({ id: sid(it?.id, 'i' + ii), s: STYLES.includes(it?.s) ? it.s : 'brigadeiro', price: p, on: it?.on !== false, n: t3(it?.n), d: t3(it?.d) });
    }
    const pr = k.promo;
    const promo = pr && Number.isInteger(pr.q) && pr.q >= 2 && pr.q <= 50 && price(pr.p) ? { q: pr.q, p: price(pr.p) } : null;
    cats.push({ id: sid(k.id, 'c' + ci), shape: SHAPES.includes(k.shape) ? k.shape : 'truffle', on: k.on !== false, n: t3(k.n), d: t3(k.d), promo, items });
  }
  const b = d.brand && typeof d.brand === 'object' ? d.brand : {};
  const brand = { name: str(b.name, 40).trim() || 'Lary Cakes', tag: t3(b.tag, 80), about1: t3(b.about1, 600), about2: t3(b.about2, 600), wa: str(b.wa, 30).replace(/[^\d+]/g, '').slice(0, 20) };
  return { v: 2, brand, contact: { p1: str(c.p1), p2: str(c.p2), email: str(c.email), addr: str(c.addr), ig, fb }, cats };
}

// ---------- HTTP ----------
const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};
function body(req) {
  return new Promise((ok, fail) => {
    let size = 0; const parts = [];
    req.on('data', c => { size += c.length; if (size > 200e3) { fail(new Error('grande')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch { fail(new Error('json')); } });
    req.on('error', fail);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  const url = new URL(req.url, 'http://x');
  const p = url.pathname, m = req.method;
  try {
    if (m === 'GET' && (p === '/' || p === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    if (m === 'GET' && p.startsWith('/photos/') && PHOTOS.has(p.slice(8))) {
      const photo = await readFile(new URL('./public/photos/' + p.slice(8), import.meta.url));
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
      return res.end(photo);
    }
    if (m === 'GET' && p === '/api/config') {
      const r = await db.execute('SELECT data FROM config WHERE id = 1');
      return send(res, 200, { data: r.rows[0] ? JSON.parse(r.rows[0].data) : null });
    }
    if (m === 'GET' && p === '/api/admin/status') {
      return send(res, 200, { hasAdmin: (await adminCount()) > 0 });
    }
    if (m === 'POST' && p === '/api/register') {
      if (limited(req, 'reg', 5) || limited(null, 'reg-all', 20)) return send(res, 429, { error: 'Muitas tentativas. Espere 1 minuto.' });
      const { code, email, password } = await body(req);
      if (!sameBuf(sha(code), sha(SETUP_CODE))) return send(res, 401, { error: 'Código de convite errado.' });
      const e = str(email, 254).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return send(res, 400, { error: 'E-mail inválido.' });
      if (String(password || '').length < 8) return send(res, 400, { error: 'A senha precisa de pelo menos 8 caracteres.' });
      const codeHash = sha('code:' + SETUP_CODE).toString('hex');
      const used = await db.execute({ sql: 'SELECT 1 FROM admins WHERE code_hash = ?', args: [codeHash] });
      if (used.rows.length) return send(res, 403, { error: 'Este código de convite já foi usado. Peça um código novo.' });
      const exists = await db.execute({ sql: 'SELECT 1 FROM admins WHERE email = ?', args: [e] });
      if (exists.rows.length) return send(res, 403, { error: 'Já existe uma conta com este e-mail. Use "Entrar".' });
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(password, salt)).toString('hex');
      await db.execute({ sql: 'INSERT INTO admins (email, salt, hash, created_at, code_hash) VALUES (?, ?, ?, ?, ?)', args: [e, salt, hash, new Date().toISOString(), codeHash] });
      return send(res, 200, { token: makeToken(e, hash) });
    }
    if (m === 'POST' && p === '/api/login') {
      if (limited(req, 'login', 5)) return send(res, 429, { error: 'Muitas tentativas. Espere 1 minuto.' });
      const { email, password } = await body(req);
      const e = str(email, 254).trim().toLowerCase();
      // Limite também por conta, para não se conseguir adivinhar a senha trocando de IP.
      if (limited(null, 'login-acc:' + e, 10)) return send(res, 429, { error: 'Muitas tentativas. Espere 1 minuto.' });
      const r = await db.execute({ sql: 'SELECT salt, hash FROM admins WHERE email = ?', args: [e] });
      const row = r.rows[0];
      const got = await scrypt(password, row ? row.salt : 'x');
      const ok = row && sameBuf(got, Buffer.from(row.hash, 'hex'));
      return ok ? send(res, 200, { token: makeToken(e, row.hash) }) : send(res, 401, { error: 'E-mail ou senha errados.' });
    }
    if (m === 'GET' && p === '/api/admins') {
      const who = (await validToken(req));
      if (!who) return send(res, 401, { error: 'Sessão expirada.' });
      const r = await db.execute('SELECT email, created_at FROM admins ORDER BY created_at');
      return send(res, 200, { me: who, list: r.rows.map(x => ({ email: x.email, created_at: x.created_at })) });
    }
    if (m === 'DELETE' && p === '/api/admins') {
      const who = (await validToken(req));
      if (!who) return send(res, 401, { error: 'Sessão expirada.' });
      const e = str(url.searchParams.get('email'), 254).toLowerCase();
      if (e === who) return send(res, 400, { error: 'Não pode remover a sua própria conta.' });
      await db.execute({ sql: 'DELETE FROM admins WHERE email = ?', args: [e] });
      return send(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/password') {
      const who = (await validToken(req));
      if (!who) return send(res, 401, { error: 'Sessão expirada.' });
      if (limited(req, 'pw', 5)) return send(res, 429, { error: 'Muitas tentativas. Espere 1 minuto.' });
      const { current, next } = await body(req);
      const row = (await db.execute({ sql: 'SELECT salt, hash FROM admins WHERE email = ?', args: [who] })).rows[0];
      if (!row || !sameBuf(await scrypt(current, row.salt), Buffer.from(row.hash, 'hex'))) return send(res, 401, { error: 'A senha atual está errada.' });
      if (String(next || '').length < 8) return send(res, 400, { error: 'A senha nova precisa de pelo menos 8 caracteres.' });
      const salt = crypto.randomBytes(16).toString('hex'), hash = (await scrypt(next, salt)).toString('hex');
      await db.execute({ sql: 'UPDATE admins SET salt = ?, hash = ? WHERE email = ?', args: [salt, hash, who] });
      return send(res, 200, { ok: true, token: makeToken(who, hash) });
    }
    if (m === 'PUT' && p === '/api/config') {
      if (!(await validToken(req))) return send(res, 401, { error: 'Sessão expirada.' });
      const clean = validate(await body(req));
      if (!clean) return send(res, 400, { error: 'Dados inválidos.' });
      await db.execute({
        sql: 'INSERT INTO config (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        args: [JSON.stringify(clean), new Date().toISOString()]
      });
      return send(res, 200, { ok: true, data: clean });
    }
    if (m === 'POST' && p === '/api/subscribe') {
      if (limited(req, 'sub', 5)) return send(res, 429, { error: 'Muitas tentativas.' });
      const { email, lang } = await body(req);
      const e = str(email, 254).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return send(res, 400, { error: 'E-mail inválido.' });
      await db.execute({
        sql: 'INSERT OR IGNORE INTO subscribers (email, lang, created_at) VALUES (?, ?, ?)',
        args: [e, ['pt', 'es', 'en'].includes(lang) ? lang : null, new Date().toISOString()]
      });
      return send(res, 200, { ok: true });
    }
    if (m === 'GET' && p === '/api/subscribers') {
      if (!(await validToken(req))) return send(res, 401, { error: 'Sessão expirada.' });
      const r = await db.execute('SELECT email, lang, created_at FROM subscribers ORDER BY created_at DESC');
      return send(res, 200, { list: r.rows.map(x => ({ email: x.email, lang: x.lang, created_at: x.created_at })) });
    }
    send(res, 404, { error: 'Não encontrado.' });
  } catch (err) {
    if (err.message === 'grande' || err.message === 'json') return send(res, 400, { error: 'Pedido inválido.' });
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Erro no servidor.' });
  }
});

server.listen(PORT, () => console.log('Lary Cakes a correr na porta ' + PORT));
