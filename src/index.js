// Parkapp – Cloudflare Worker (API) + statische Oberfläche aus /public
// Rollen: admin, ranger, specialist (Entnahmespezialist)
import { shootingWindow, romeParts, romeToday } from './sun.js';
import { generateVapid, sendPush } from './push.js';

const PBKDF2_ITERATIONS = 100000; // Maximum, das Workers für PBKDF2 erlaubt
const SESSION_DAYS = 14;
const ALL = ['admin', 'ranger', 'specialist'];
const STAFF = ['admin', 'ranger'];
const ADMIN = ['admin'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Interner Fehler' }, 500);
    }
  },
  // Zeitgesteuert (siehe wrangler.jsonc): offene Entnahmen nach Ende der Schusszeit beenden
  async scheduled(event, env, ctx) {
    ctx.waitUntil(closeExpired(env));
  },
};

/* ---------- Hilfsfunktionen ---------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

async function readJson(request) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) fail(415, 'JSON erwartet');
  let body;
  try { body = await request.json(); } catch { fail(400, 'Ungültiges JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Ungültige Anfrage');
  return body;
}

function text(v, label, { required = true, max = 100, min = 1 } = {}) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (!s) { if (required) fail(400, `${label} fehlt`); return null; }
  if (s.length < min) fail(400, `${label} ist zu kurz`);
  if (s.length > max) fail(400, `${label} ist zu lang`);
  return s;
}
function email(v, { required = true } = {}) {
  const s = text(v, 'E-Mail', { required, max: 200 });
  if (s == null) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'E-Mail ist ungültig');
  return s.toLowerCase();
}
function phone(v, { required = true } = {}) {
  const s = text(v, 'Telefonnummer', { required, max: 30 });
  if (s == null) return null;
  if (!/^\+?[0-9 ()\/.-]{6,30}$/.test(s)) fail(400, 'Telefonnummer ist ungültig');
  return s;
}
function birthDate(v) {
  const s = text(v, 'Geburtsdatum', { max: 10 });
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!d || d.getUTCDate() !== +m[3] || d.getUTCMonth() !== +m[2] - 1) fail(400, 'Geburtsdatum ist ungültig');
  const age = (Date.now() - d.getTime()) / (365.25 * 864e5);
  if (age < 16 || age > 110) fail(400, 'Geburtsdatum ist nicht plausibel');
  return s;
}
function username(v) {
  const s = text(v, 'Benutzername', { max: 40, min: 3 }).toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(s)) fail(400, 'Benutzername: nur Buchstaben a–z, Ziffern, Punkt, Binde- und Unterstrich');
  return s;
}
function password(v, label = 'Passwort') {
  if (typeof v !== 'string' || v.length < 8) fail(400, `${label} muss mindestens 8 Zeichen haben`);
  if (v.length > 200) fail(400, `${label} ist zu lang`);
  return v;
}
function id(v, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) fail(400, `${label} ist ungültig`);
  return n;
}
function idList(v, label) {
  if (!Array.isArray(v)) fail(400, `${label} fehlt`);
  return [...new Set(v.map((x) => id(x, label)))];
}

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function pbkdf2(pw, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(pw, salt, PBKDF2_ITERATIONS))}`;
}
async function verifyPassword(pw, stored) {
  const [alg, iter, salt, hash] = String(stored).split('$');
  if (alg !== 'pbkdf2') return false;
  const a = await pbkdf2(pw, unb64(salt), Number(iter));
  const b = unb64(hash);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

function isConstraint(e, kind) {
  return String(e?.message || e).includes(kind);
}

/* ---------- Sessions ---------- */

function getCookie(request, name) {
  const c = request.headers.get('cookie') || '';
  for (const part of c.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}
function sessionCookie(url, token, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
async function currentUser(request, env) {
  const token = getCookie(request, 'sid');
  if (!token) return null;
  return await env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`
  ).bind(await sha256(token), Date.now()).first();
}
async function createSession(env, url, userId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), userId, Date.now() + SESSION_DAYS * 864e5),
  ]);
  return sessionCookie(url, token, SESSION_DAYS * 86400);
}

/* ---------- Router ---------- */

const routes = [];
function route(method, path, opts, handler) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '(\\d+)'; }) + '$');
  routes.push({ method, re, keys, opts, handler });
}

async function handleApi(request, env, url) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) fail(403, 'Ungültige Herkunft');
  }
  for (const r of routes) {
    if (r.method !== request.method) continue;
    const m = url.pathname.match(r.re);
    if (!m) continue;
    const ctx = { request, env, url, params: {} };
    r.keys.forEach((k, i) => (ctx.params[k] = Number(m[i + 1])));
    if (r.opts.roles) {
      ctx.user = await currentUser(request, env);
      if (!ctx.user) fail(401, 'Nicht angemeldet');
      if (ctx.user.must_change_password && !r.opts.duringPasswordChange) fail(403, 'Bitte zuerst das Passwort ändern');
      if (!r.opts.roles.includes(ctx.user.role)) fail(403, 'Keine Berechtigung');
    }
    if (['POST', 'PUT', 'PATCH'].includes(request.method)) ctx.body = await readJson(request);
    return await r.handler(ctx);
  }
  fail(404, 'Nicht gefunden');
}

/* ---------- Daten-Abfragen ---------- */

async function rangerAreaIds(env, userId) {
  const { results } = await env.DB.prepare('SELECT area_id FROM ranger_areas WHERE user_id = ?').bind(userId).all();
  return results.map((r) => r.area_id);
}

async function loadStructure(env, areaIds = null) {
  const [areas, circles, communities, counts, zones] = await env.DB.batch([
    env.DB.prepare('SELECT id, name FROM areas ORDER BY name'),
    env.DB.prepare('SELECT id, area_id, name, zone_rule FROM circles ORDER BY name'),
    env.DB.prepare('SELECT id, circle_id, name FROM communities ORDER BY name'),
    env.DB.prepare(`SELECT community_id, status, COUNT(*) AS n FROM users
                    WHERE role = 'specialist' GROUP BY community_id, status`),
    env.DB.prepare('SELECT id, community_id, name FROM zones ORDER BY name'),
  ]);
  const byComm = {};
  for (const z of zones.results) (byComm[z.community_id] ??= []).push(z);
  const cnt = {};
  for (const r of counts.results) (cnt[r.community_id] ??= {})[r.status] = r.n;
  const byCircle = {};
  for (const c of communities.results)
    (byCircle[c.circle_id] ??= []).push({ ...c, zones: byComm[c.id] || [], specialists_active: cnt[c.id]?.active || 0, specialists_pending: cnt[c.id]?.pending || 0 });
  const byArea = {};
  for (const c of circles.results) (byArea[c.area_id] ??= []).push({ ...c, communities: byCircle[c.id] || [] });
  return areas.results
    .filter((a) => !areaIds || areaIds.includes(a.id))
    .map((a) => ({ ...a, circles: byArea[a.id] || [] }));
}

async function publicUser(env, u) {
  const out = {
    id: u.id, role: u.role, username: u.username, email: u.email,
    first_name: u.first_name, last_name: u.last_name, phone: u.phone, birth_date: u.birth_date,
    status: u.status, must_change_password: !!u.must_change_password,
  };
  if (u.role === 'specialist') {
    out.community = await env.DB.prepare(
      `SELECT cm.id, cm.name, ci.name AS circle_name, a.name AS area_name
       FROM communities cm JOIN circles ci ON ci.id = cm.circle_id JOIN areas a ON a.id = ci.area_id
       WHERE cm.id = ?`
    ).bind(u.community_id).first();
  }
  if (u.role === 'ranger') {
    const { results } = await env.DB.prepare(
      'SELECT a.id, a.name FROM ranger_areas ra JOIN areas a ON a.id = ra.area_id WHERE ra.user_id = ? ORDER BY a.name'
    ).bind(u.id).all();
    out.areas = results;
  }
  return out;
}

/* ---------- Ersteinrichtung ---------- */

route('GET', '/api/setup', {}, async ({ env }) => {
  const admin = await env.DB.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").first();
  return json({ needed: !admin });
});

route('POST', '/api/setup', {}, async ({ env, body }) => {
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const stored = await env.DB.prepare("SELECT value FROM settings WHERE key = 'setup_token_hash'").first();
  const valid = token && ((env.SETUP_TOKEN && token === env.SETUP_TOKEN) || (stored && (await sha256(token)) === stored.value));
  if (!env.SETUP_TOKEN && !stored) fail(503, 'Kein Einrichtungs-Code konfiguriert');
  if (!valid) fail(403, 'Einrichtungs-Code ist falsch');
  const admin = await env.DB.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").first();
  if (admin) fail(409, 'Es gibt bereits einen Admin');
  await env.DB.prepare(
    `INSERT INTO users (role, username, password_hash, first_name, last_name, email)
     VALUES ('admin', ?, ?, ?, ?, ?)`
  ).bind(username(body.username), await hashPassword(password(body.password)),
    text(body.first_name, 'Vorname'), text(body.last_name, 'Nachname'), email(body.email, { required: false })).run();
  await env.DB.prepare("DELETE FROM settings WHERE key = 'setup_token_hash'").run(); // Code ist nur einmal gültig
  return json({ ok: true }, 201);
});

/* ---------- Anmeldung ---------- */

route('POST', '/api/login', {}, async ({ env, url, body }) => {
  const login = text(body.login, 'Benutzername / E-Mail', { max: 200 }).toLowerCase();
  const pw = typeof body.password === 'string' ? body.password : '';
  const u = await env.DB.prepare('SELECT * FROM users WHERE username = ? OR email = ?').bind(login, login).first();
  const ok = u ? await verifyPassword(pw, u.password_hash) : (await hashPassword('dummy'), false);
  if (!ok) fail(401, 'Anmeldedaten sind falsch');
  if (u.status === 'pending') fail(403, 'Ihr Konto wartet noch auf die Freischaltung durch einen Ranger.');
  if (u.status === 'rejected') fail(403, 'Ihre Registrierung wurde abgelehnt.');
  if (u.status === 'inactive') fail(403, 'Ihr Konto ist deaktiviert.');
  const cookie = await createSession(env, url, u.id);
  return json({ user: await publicUser(env, u) }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/logout', {}, async ({ env, url, request }) => {
  const token = getCookie(request, 'sid');
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(url, '', 0) });
});

route('GET', '/api/me', { roles: ALL, duringPasswordChange: true }, async ({ env, user }) =>
  json({ user: await publicUser(env, user) }));

route('POST', '/api/me/password', { roles: ALL, duringPasswordChange: true }, async ({ env, url, user, body }) => {
  if (!(await verifyPassword(String(body.current ?? ''), user.password_hash))) fail(400, 'Aktuelles Passwort ist falsch');
  const pw = password(body.new, 'Neues Passwort');
  if (pw === body.current) fail(400, 'Das neue Passwort muss sich vom alten unterscheiden');
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = datetime('now') WHERE id = ?")
      .bind(await hashPassword(pw), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  const cookie = await createSession(env, url, user.id); // andere Geräte werden abgemeldet
  return json({ ok: true }, 200, { 'set-cookie': cookie });
});

route('PUT', '/api/me', { roles: ALL }, async ({ env, user, body }) => {
  const ph = phone(body.phone, { required: user.role === 'specialist' });
  await env.DB.prepare("UPDATE users SET phone = ?, updated_at = datetime('now') WHERE id = ?").bind(ph, user.id).run();
  return json({ ok: true });
});

/* ---------- Registrierung Entnahmespezialisten ---------- */

route('GET', '/api/public/communities', {}, async ({ env }) => {
  const { results } = await env.DB.prepare(
    `SELECT cm.id, cm.name, ci.name AS circle_name, a.name AS area_name
     FROM communities cm JOIN circles ci ON ci.id = cm.circle_id JOIN areas a ON a.id = ci.area_id
     ORDER BY a.name, ci.name, cm.name`
  ).all();
  return json({ communities: results });
});

route('POST', '/api/register', {}, async ({ env, body }) => {
  if (body.consent !== true) fail(400, 'Bitte der Datenverarbeitung zustimmen');
  const data = {
    first_name: text(body.first_name, 'Vorname'),
    last_name: text(body.last_name, 'Nachname'),
    email: email(body.email),
    phone: phone(body.phone),
    birth_date: birthDate(body.birth_date),
    community_id: id(body.community_id, 'Entnahmegemeinde'),
    password: password(body.password),
  };
  const comm = await env.DB.prepare('SELECT id FROM communities WHERE id = ?').bind(data.community_id).first();
  if (!comm) fail(400, 'Entnahmegemeinde existiert nicht');
  if (await env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(data.email).first())
    fail(409, 'Mit dieser E-Mail ist bereits jemand registriert');
  const uname = await freeUsername(env, data.first_name, data.last_name);
  try {
    await env.DB.prepare(
      `INSERT INTO users (role, username, email, password_hash, first_name, last_name, phone, birth_date, community_id, status)
       VALUES ('specialist', ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
    ).bind(uname, data.email, await hashPassword(data.password), data.first_name, data.last_name,
      data.phone, data.birth_date, data.community_id).run();
  } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'Registrierung fehlgeschlagen, bitte erneut versuchen');
    throw e;
  }
  return json({ ok: true, username: uname }, 201);
});

/* ---------- Struktur: Gebiete / Entnahmekreise / Entnahmegemeinden ---------- */

route('GET', '/api/structure', { roles: ALL }, async ({ env, user }) => {
  let areaIds = null;
  if (user.role === 'ranger') areaIds = await rangerAreaIds(env, user.id);
  if (user.role === 'specialist') {
    const r = await env.DB.prepare(
      'SELECT ci.area_id FROM communities cm JOIN circles ci ON ci.id = cm.circle_id WHERE cm.id = ?'
    ).bind(user.community_id).first();
    areaIds = r ? [r.area_id] : [];
  }
  return json({ areas: await loadStructure(env, areaIds) });
});

const LEVELS = {
  areas: { table: 'areas', parent: null, label: 'Gebiet', child: 'Entnahmekreise oder Ranger' },
  circles: { table: 'circles', parent: ['area_id', 'areas', 'Gebiet'], label: 'Entnahmekreis', child: 'Entnahmegemeinden' },
  communities: { table: 'communities', parent: ['circle_id', 'circles', 'Entnahmekreis'], label: 'Entnahmegemeinde', child: 'Zonen oder Entnahmespezialisten' },
  zones: { table: 'zones', parent: ['community_id', 'communities', 'Entnahmegemeinde'], label: 'Zone', child: 'Einträge' },
};

for (const [path, L] of Object.entries(LEVELS)) {
  route('POST', `/api/${path}`, { roles: ADMIN }, async ({ env, body }) => {
    const name = text(body.name, 'Name');
    try {
      if (L.parent) {
        const [col, ptable, plabel] = L.parent;
        const pid = id(body[col], plabel);
        if (!(await env.DB.prepare(`SELECT 1 FROM ${ptable} WHERE id = ?`).bind(pid).first())) fail(400, `${plabel} existiert nicht`);
        const r = await env.DB.prepare(`INSERT INTO ${L.table} (${col}, name) VALUES (?, ?)`).bind(pid, name).run();
        return json({ id: r.meta.last_row_id }, 201);
      }
      const r = await env.DB.prepare(`INSERT INTO ${L.table} (name) VALUES (?)`).bind(name).run();
      return json({ id: r.meta.last_row_id }, 201);
    } catch (e) {
      if (isConstraint(e, 'UNIQUE')) fail(409, `${L.label} „${name}“ gibt es hier bereits`);
      throw e;
    }
  });

  route('PUT', `/api/${path}/:id`, { roles: ADMIN }, async ({ env, body, params }) => {
    const name = text(body.name, 'Name');
    try {
      const r = await env.DB.prepare(`UPDATE ${L.table} SET name = ? WHERE id = ?`).bind(name, params.id).run();
      if (!r.meta.changes) fail(404, `${L.label} nicht gefunden`);
    } catch (e) {
      if (isConstraint(e, 'UNIQUE')) fail(409, `${L.label} „${name}“ gibt es hier bereits`);
      throw e;
    }
    return json({ ok: true });
  });

  route('DELETE', `/api/${path}/:id`, { roles: ADMIN }, async ({ env, params }) => {
    try {
      const r = await env.DB.prepare(`DELETE FROM ${L.table} WHERE id = ?`).bind(params.id).run();
      if (!r.meta.changes) fail(404, `${L.label} nicht gefunden`);
    } catch (e) {
      if (isConstraint(e, 'FOREIGN KEY')) fail(409, `${L.label} kann nicht gelöscht werden, solange noch ${L.child} zugeordnet sind`);
      throw e;
    }
    return json({ ok: true });
  });
}

/* ---------- Ranger (nur Admin) ---------- */

route('GET', '/api/rangers', { roles: ADMIN }, async ({ env }) => {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.username, u.first_name, u.last_name, u.email, u.phone, u.status, u.must_change_password,
            (SELECT json_group_array(area_id) FROM ranger_areas WHERE user_id = u.id) AS area_ids
     FROM users u WHERE u.role = 'ranger' ORDER BY u.last_name, u.first_name`
  ).all();
  return json({ rangers: results.map((r) => ({ ...r, area_ids: JSON.parse(r.area_ids), must_change_password: !!r.must_change_password })) });
});

async function checkAreas(env, areaIds) {
  if (!areaIds.length) fail(400, 'Bitte mindestens ein Gebiet als Zuständigkeitsbereich wählen');
  const { results } = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM areas WHERE id IN (${areaIds.map(() => '?').join(',')})`
  ).bind(...areaIds).all();
  if (results[0].n !== areaIds.length) fail(400, 'Ein gewähltes Gebiet existiert nicht');
}

route('POST', '/api/rangers', { roles: ADMIN }, async ({ env, body }) => {
  const d = {
    username: username(body.username),
    first_name: text(body.first_name, 'Vorname'),
    last_name: text(body.last_name, 'Nachname'),
    email: email(body.email, { required: false }),
    phone: phone(body.phone, { required: false }),
    password: password(body.password, 'Startpasswort'),
    area_ids: idList(body.area_ids, 'Gebiet'),
  };
  await checkAreas(env, d.area_ids);
  let userId;
  try {
    const r = await env.DB.prepare(
      `INSERT INTO users (role, username, email, phone, password_hash, first_name, last_name, must_change_password)
       VALUES ('ranger', ?, ?, ?, ?, ?, ?, 1)`
    ).bind(d.username, d.email, d.phone, await hashPassword(d.password), d.first_name, d.last_name).run();
    userId = r.meta.last_row_id;
  } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'Benutzername oder E-Mail ist bereits vergeben');
    throw e;
  }
  await env.DB.batch(d.area_ids.map((a) =>
    env.DB.prepare('INSERT INTO ranger_areas (user_id, area_id) VALUES (?, ?)').bind(userId, a)));
  return json({ id: userId }, 201);
});

route('PUT', '/api/rangers/:id', { roles: ADMIN }, async ({ env, body, params }) => {
  const existing = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'ranger'").bind(params.id).first();
  if (!existing) fail(404, 'Ranger nicht gefunden');
  const status = body.status === 'inactive' ? 'inactive' : 'active';
  const areaIds = idList(body.area_ids, 'Gebiet');
  await checkAreas(env, areaIds);
  const stmts = [
    env.DB.prepare(
      `UPDATE users SET first_name = ?, last_name = ?, email = ?, phone = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(text(body.first_name, 'Vorname'), text(body.last_name, 'Nachname'),
      email(body.email, { required: false }), phone(body.phone, { required: false }), status, params.id),
    env.DB.prepare('DELETE FROM ranger_areas WHERE user_id = ?').bind(params.id),
    ...areaIds.map((a) => env.DB.prepare('INSERT INTO ranger_areas (user_id, area_id) VALUES (?, ?)').bind(params.id, a)),
  ];
  if (status === 'inactive') stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id));
  try { await env.DB.batch(stmts); } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'E-Mail ist bereits vergeben');
    throw e;
  }
  return json({ ok: true });
});

route('POST', '/api/rangers/:id/reset-password', { roles: ADMIN }, async ({ env, body, params }) => {
  const pw = password(body.password, 'Neues Startpasswort');
  const r = await env.DB.prepare(
    "UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = datetime('now') WHERE id = ? AND role = 'ranger'"
  ).bind(await hashPassword(pw), params.id).run();
  if (!r.meta.changes) fail(404, 'Ranger nicht gefunden');
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id).run();
  return json({ ok: true });
});

/* ---------- Entnahmespezialisten (Admin: alle, Ranger: eigener Bereich) ---------- */

const SPECIALIST_SELECT = `
  SELECT u.id, u.username, u.first_name, u.last_name, u.email, u.phone, u.birth_date, u.status, u.created_at, u.banned, u.banned_until,
         cm.id AS community_id, cm.name AS community_name, ci.id AS circle_id, ci.name AS circle_name, a.id AS area_id, a.name AS area_name
  FROM users u
  JOIN communities cm ON cm.id = u.community_id
  JOIN circles ci ON ci.id = cm.circle_id
  JOIN areas a ON a.id = ci.area_id
  WHERE u.role = 'specialist'`;

route('GET', '/api/specialists', { roles: STAFF }, async ({ env, user, url }) => {
  let sql = SPECIALIST_SELECT;
  const args = [];
  if (user.role === 'ranger') {
    sql += ' AND a.id IN (SELECT area_id FROM ranger_areas WHERE user_id = ?)';
    args.push(user.id);
  }
  const status = url.searchParams.get('status');
  if (['pending', 'active', 'rejected', 'inactive'].includes(status)) { sql += ' AND u.status = ?'; args.push(status); }
  sql += " ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, u.last_name, u.first_name";
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return json({ specialists: results });
});

route('POST', '/api/specialists/:id/status', { roles: STAFF }, async ({ env, user, body, params }) => {
  const status = body.status;
  if (!['active', 'rejected', 'inactive'].includes(status)) fail(400, 'Ungültiger Status');
  const s = await env.DB.prepare(SPECIALIST_SELECT + ' AND u.id = ?').bind(params.id).first();
  if (!s) fail(404, 'Entnahmespezialist nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(s.area_id))
    fail(403, 'Dieser Entnahmespezialist liegt nicht in Ihrem Zuständigkeitsbereich');
  const stmts = [env.DB.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(status, params.id)];
  if (status !== 'active') stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(params.id));
  await env.DB.batch(stmts);
  return json({ ok: true });
});

/* ---------- Entnahmen (Start / Ende, Live- und Tagesübersicht) ---------- */

const OUTING_SELECT = `
  SELECT o.id, o.started_at, o.ended_at, o.auto_ended,
         u.id AS user_id, u.first_name, u.last_name, u.phone, u.username, u.email,
         z.id AS zone_id, z.name AS zone_name,
         cm.name AS community_name, ci.name AS circle_name, a.id AS area_id, a.name AS area_name
  FROM outings o
  JOIN users u ON u.id = o.user_id
  JOIN zones z ON z.id = o.zone_id
  JOIN communities cm ON cm.id = z.community_id
  JOIN circles ci ON ci.id = cm.circle_id
  JOIN areas a ON a.id = ci.area_id`;

function scopeFilter(user, args) {
  if (user.role !== 'ranger') return '';
  args.push(user.id);
  return ' AND a.id IN (SELECT area_id FROM ranger_areas WHERE user_id = ?)';
}

async function activeOuting(env, userId) {
  return await env.DB.prepare(OUTING_SELECT + ' WHERE o.user_id = ? AND o.ended_at IS NULL').bind(userId).first();
}

// Entnahmespezialist: aktueller Stand + wählbare Zonen seiner Gemeinde
route('GET', '/api/outings/current', { roles: ['specialist'] }, async ({ env, user }) => {
  const { results: zones } = await env.DB.prepare(
    'SELECT id, name FROM zones WHERE community_id = ? ORDER BY name'
  ).bind(user.community_id).all();
  await closeExpired(env);
  const lock = await zoneLock(env, user);
  return json({
    shooting: await userWindow(env, user),
    ban: banInfo(user),
    stats: await outingStats(env, user.id),
    active: await activeOuting(env, user.id),
    rule: lock.rule, lock,
    zones: zones.map((z) => ({ ...z, allowed: !lock.zoneId || lock.zoneId === z.id })),
  });
});

route('POST', '/api/outings/start', { roles: ['specialist'] }, async ({ env, user, body }) => {
  await closeExpired(env);
  const win = await userWindow(env, user);
  if (win && Date.now() >= Date.parse(win.end_at))
    fail(403, `Die Schusszeit ist heute um ${win.end} Uhr zu Ende gegangen. Ab 0:00 Uhr kannst du wieder eine Entnahme starten.`);
  const ban = banInfo(user);
  if (ban) fail(403, ban.permanent ? 'Du bist gesperrt und kannst keine Entnahme starten.'
    : `Du bist noch ${ban.days} ${ban.days === 1 ? 'Tag' : 'Tage'} gesperrt (wieder ab ${ban.free_from.split('-').reverse().join('.')}).`);
  const zoneId = id(body.zone_id, 'Zone');
  const zone = await env.DB.prepare('SELECT id FROM zones WHERE id = ? AND community_id = ?').bind(zoneId, user.community_id).first();
  if (!zone) fail(400, 'Diese Zone gehört nicht zu deiner Entnahmegemeinde');
  const lock = await zoneLock(env, user);
  if (lock.zoneId && lock.zoneId !== zoneId) fail(409, `Du kannst ${lock.period} nur in der Zone „${lock.zoneName}“ unterwegs sein.`);
  try {
    await env.DB.prepare('INSERT INTO outings (user_id, zone_id, started_at) VALUES (?, ?, ?)')
      .bind(user.id, zoneId, new Date().toISOString()).run();
  } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'Du hast bereits eine laufende Entnahme');
    throw e;
  }
  return json({ active: await activeOuting(env, user.id) }, 201);
});

route('POST', '/api/outings/end', { roles: ['specialist'] }, async ({ env, user }) => {
  const r = await env.DB.prepare('UPDATE outings SET ended_at = ? WHERE user_id = ? AND ended_at IS NULL')
    .bind(new Date().toISOString(), user.id).run();
  if (!r.meta.changes) fail(409, 'Es läuft keine Entnahme');
  return json({ ok: true });
});

// Ranger/Admin: wer ist gerade unterwegs
route('GET', '/api/outings/active', { roles: STAFF }, async ({ env, user }) => {
  await closeExpired(env);
  const args = [];
  const sql = OUTING_SELECT + ' WHERE o.ended_at IS NULL' + scopeFilter(user, args) +
    ' ORDER BY a.name, z.name, o.started_at';
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  const cfg = await shootCfg(env);
  let areas = (await env.DB.prepare('SELECT id, name, sun_offset FROM areas ORDER BY name').all()).results;
  if (user.role === 'ranger') { const mine = await rangerAreaIds(env, user.id); areas = areas.filter((a) => mine.includes(a.id)); }
  const today = romeToday();
  const windows = areas.map((a) => ({ area: a.name, ...shootingWindow(today, a.sun_offset, cfg.startBefore, cfg.endOffset) }));
  return json({ outings: results, now: new Date().toISOString(), windows });
});

// Ranger/Admin: alle Entnahmen, die einen Zeitraum berühren (Tagesübersicht)
route('GET', '/api/outings', { roles: STAFF }, async ({ env, user, url }) => {
  const from = new Date(url.searchParams.get('from') || '');
  const to = new Date(url.searchParams.get('to') || '');
  if (isNaN(from) || isNaN(to) || to <= from || to - from > 800 * 864e5) fail(400, 'Ungültiger Zeitraum');
  await closeExpired(env);
  const args = [to.toISOString(), from.toISOString()];
  const sql = OUTING_SELECT + ' WHERE o.started_at < ? AND (o.ended_at IS NULL OR o.ended_at >= ?)' +
    scopeFilter(user, args) + ' ORDER BY o.started_at';
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return json({ outings: results, now: new Date().toISOString() });
});

/* ---------- Regel für den Zonenwechsel ---------- */

const TZ = 'Europe/Rome';
const ZONE_RULES = ['day', 'halfday', 'free'];
const localFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
function localParts(d) {
  const p = Object.fromEntries(localFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

// Welche Zone ist für den Entnahmespezialisten gerade festgelegt (oder keine)?
async function zoneLock(env, user) {
  const c = await env.DB.prepare(
    'SELECT ci.zone_rule FROM communities cm JOIN circles ci ON ci.id = cm.circle_id WHERE cm.id = ?'
  ).bind(user.community_id).first();
  const rule = c?.zone_rule || 'free';
  const now = localParts(new Date());
  const period = rule === 'day' ? 'heute' : now.hour < 12 ? 'heute Vormittag' : 'heute Nachmittag';
  if (rule === 'free') return { rule, period, zoneId: null, zoneName: null };
  const since = new Date(Date.now() - 36 * 3600e3).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT o.zone_id, o.started_at, z.name FROM outings o JOIN zones z ON z.id = o.zone_id
     WHERE o.user_id = ? AND o.started_at >= ? ORDER BY o.started_at`
  ).bind(user.id, since).all();
  const half = (h) => (h < 12 ? 'am' : 'pm');
  const first = results.find((o) => {
    const p = localParts(new Date(o.started_at));
    return p.date === now.date && (rule === 'day' || half(p.hour) === half(now.hour));
  });
  return { rule, period, zoneId: first?.zone_id ?? null, zoneName: first?.name ?? null };
}

// Ranger (eigenes Gebiet) oder Admin stellt die Regel pro Entnahmekreis ein
route('PUT', '/api/circles/:id/zone-rule', { roles: STAFF }, async ({ env, user, body, params }) => {
  if (!ZONE_RULES.includes(body.zone_rule)) fail(400, 'Ungültige Einstellung');
  const c = await env.DB.prepare('SELECT id, area_id FROM circles WHERE id = ?').bind(params.id).first();
  if (!c) fail(404, 'Entnahmekreis nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(c.area_id))
    fail(403, 'Dieser Entnahmekreis liegt nicht in Ihrem Zuständigkeitsbereich');
  await env.DB.prepare('UPDATE circles SET zone_rule = ? WHERE id = ?').bind(body.zone_rule, params.id).run();
  return json({ ok: true });
});

/* ---------- Statistik für den Entnahmespezialisten ---------- */

async function outingStats(env, userId) {
  const { results } = await env.DB.prepare(
    `SELECT o.started_at, o.ended_at, z.name AS zone_name, cm.name AS community_name
     FROM outings o JOIN zones z ON z.id = o.zone_id JOIN communities cm ON cm.id = z.community_id
     WHERE o.user_id = ?`
  ).bind(userId).all();
  const now = Date.now();
  const zones = {};
  let minutes = 0;
  for (const o of results) {
    const m = Math.max(0, ((o.ended_at ? Date.parse(o.ended_at) : now) - Date.parse(o.started_at)) / 60000);
    minutes += m;
    const z = (zones[o.zone_name + '|' + o.community_name] ??= { zone_name: o.zone_name, community_name: o.community_name, count: 0, minutes: 0 });
    z.count++;
    z.minutes += m;
  }
  return {
    count: results.length,
    minutes: Math.round(minutes),
    zones: Object.values(zones).map((z) => ({ ...z, minutes: Math.round(z.minutes) })).sort((a, b) => b.count - a.count || b.minutes - a.minutes),
  };
}

/* ---------- Detailansicht eines Entnahmespezialisten (Ranger / Admin) ---------- */

route('GET', '/api/specialists/:id', { roles: STAFF }, async ({ env, user, params }) => {
  const s = await env.DB.prepare(SPECIALIST_SELECT + ' AND u.id = ?').bind(params.id).first();
  if (!s) fail(404, 'Entnahmespezialist nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(s.area_id))
    fail(403, 'Dieser Entnahmespezialist liegt nicht in Ihrem Zuständigkeitsbereich');
  const extra = await env.DB.prepare('SELECT username, updated_at FROM users WHERE id = ?').bind(params.id).first();
  const { results: outings } = await env.DB.prepare(OUTING_SELECT + ' WHERE o.user_id = ? ORDER BY o.started_at DESC')
    .bind(params.id).all();
  const { results: kills } = await env.DB.prepare(KILL_SELECT + ' WHERE k.shooter_id = ? ORDER BY k.shot_at DESC').bind(params.id).all();
  return json({ specialist: { ...s, ...extra }, stats: await outingStats(env, s.id), outings, kills: kills.map(parseKill), now: new Date().toISOString() });
});

/* ---------- Benutzername vorname.nachname für Entnahmespezialisten ---------- */

function namePart(s) {
  return String(s).toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

// vorname.nachname, bei Gleichnamigen vorname.nachname2, …3 usw.
async function freeUsername(env, first, last) {
  const base = `${namePart(first)}.${namePart(last)}`.slice(0, 36);
  const { results } = await env.DB.prepare("SELECT username FROM users WHERE username = ? OR username LIKE ? || '%'")
    .bind(base, base).all();
  const taken = new Set(results.map((r) => r.username));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(base + n)) return base + n;
}

/* ---------- Abschüsse (Rotwild) ---------- */

const KILL_CLASSES = [
  ['t_hirsch', 'T-Hirsch'], ['tier', 'Tier'], ['schmaltier', 'Schmaltier'],
  ['j_hirsch', 'J-Hirsch'], ['kalb_m', 'Kalb männlich'], ['kalb_w', 'Kalb weiblich'],
];
// Körpermaße je Stück: [Schlüssel, Bezeichnung, Einheit oder 'bool', Maximalwert]
const BIO_BASE = [['gewicht', 'Gewicht aufgebrochen', 'kg', 400], ['hinterfuss', 'Hinterfußlänge', 'cm', 100], ['unterkiefer', 'Unterkieferlänge', 'mm', 500]];
const BIOMETRICS = {
  t_hirsch: [...BIO_BASE, ['enden_l', 'Enden links', 'Stk.', 30], ['enden_r', 'Enden rechts', 'Stk.', 30],
    ['stange_l', 'Stangenlänge links', 'cm', 200], ['stange_r', 'Stangenlänge rechts', 'cm', 200], ['auslage', 'Auslage', 'cm', 250]],
  j_hirsch: [...BIO_BASE, ['spiess_l', 'Spießlänge links', 'cm', 100], ['spiess_r', 'Spießlänge rechts', 'cm', 100]],
  tier: [...BIO_BASE, ['laktierend', 'Laktierend', 'bool']],
  schmaltier: BIO_BASE,
  kalb_m: BIO_BASE,
  kalb_w: BIO_BASE,
};
const CLASS_KEYS = KILL_CLASSES.map(([k]) => k);
// Begleitung: Kälber werden nicht nach Geschlecht unterschieden
const COMPANION_CLASSES = [['t_hirsch', 'T-Hirsch'], ['tier', 'Tier'], ['schmaltier', 'Schmaltier'], ['j_hirsch', 'J-Hirsch'], ['kalb', 'Kalb']];
const COMPANION_KEYS = COMPANION_CLASSES.map(([k]) => k);
function normCompanions(c) {
  const out = {};
  for (const [k, n] of Object.entries(c || {})) {
    const key = k === 'kalb_m' || k === 'kalb_w' ? 'kalb' : k;
    if (COMPANION_KEYS.includes(key) && n) out[key] = (out[key] || 0) + n;
  }
  return out;
}
const OUTING_MARGIN_MS = 30 * 60000; // Toleranz für den Schützen-Vorschlag

const KILL_SELECT = `
  SELECT k.*, z.name AS zone_name, cm.id AS community_id, cm.name AS community_name, ci.id AS circle_id, ci.name AS circle_name,
         a.id AS area_id, a.name AS area_name,
         s.first_name AS shooter_first, s.last_name AS shooter_last, s.username AS shooter_username,
         r.first_name AS recorder_first, r.last_name AS recorder_last,
         (sr.lat IS NOT NULL AND k.lat = sr.lat AND k.lng = sr.lng) AS loc_from_shot
  FROM kills k
  LEFT JOIN shot_reports sr ON sr.id = k.shot_report_id
  JOIN zones z ON z.id = k.zone_id
  JOIN communities cm ON cm.id = z.community_id
  JOIN circles ci ON ci.id = cm.circle_id
  JOIN areas a ON a.id = ci.area_id
  JOIN users s ON s.id = k.shooter_id
  JOIN users r ON r.id = k.recorded_by`;

const parseKill = (k) => k && ({ ...k, companions: normCompanions(JSON.parse(k.companions || '{}')), biometrics: JSON.parse(k.biometrics || '{}'), in_outing: !!k.in_outing, wrong_kill: !!k.wrong_kill, loc_from_shot: !!k.loc_from_shot });

async function zoneInScope(env, user, zoneId) {
  const z = await env.DB.prepare(
    `SELECT z.id, z.community_id, ci.area_id FROM zones z JOIN communities cm ON cm.id = z.community_id
     JOIN circles ci ON ci.id = cm.circle_id WHERE z.id = ?`
  ).bind(zoneId).first();
  if (!z) fail(400, 'Zone existiert nicht');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(z.area_id))
    fail(403, 'Diese Zone liegt nicht in Ihrem Zuständigkeitsbereich');
  return z;
}

async function outingMatch(env, userId, zoneId, atIso) {
  const at = Date.parse(atIso);
  const r = await env.DB.prepare(
    `SELECT 1 FROM outings WHERE user_id = ? AND zone_id = ? AND started_at <= ? AND (ended_at IS NULL OR ended_at >= ?)`
  ).bind(userId, zoneId, new Date(at + OUTING_MARGIN_MS).toISOString(), new Date(at - OUTING_MARGIN_MS).toISOString()).first();
  return !!r;
}

route('GET', '/api/kills/config', { roles: ALL }, async ({ env }) =>
  json({ classes: KILL_CLASSES, companions: COMPANION_CLASSES, biometrics: await getBiometrics(env), prices: await getPrices(env) }));

// Schützen-Vorschlag: wer war laut Entnahme-Protokoll zu dieser Zeit in der Zone, plus alle aus der Gemeinde
route('GET', '/api/kills/shooters', { roles: STAFF }, async ({ env, user, url }) => {
  const zone = await zoneInScope(env, user, id(url.searchParams.get('zone_id'), 'Zone'));
  const at = new Date(url.searchParams.get('at') || '');
  if (isNaN(at)) fail(400, 'Ungültiger Zeitpunkt');
  const { results: suggested } = await env.DB.prepare(
    `SELECT DISTINCT u.id, u.first_name, u.last_name, u.username, o.started_at, o.ended_at
     FROM outings o JOIN users u ON u.id = o.user_id
     WHERE o.zone_id = ? AND o.started_at <= ? AND (o.ended_at IS NULL OR o.ended_at >= ?)
     ORDER BY u.last_name, u.first_name`
  ).bind(zone.id, new Date(at.getTime() + OUTING_MARGIN_MS).toISOString(), new Date(at.getTime() - OUTING_MARGIN_MS).toISOString()).all();
  const { results: community } = await env.DB.prepare(
    `SELECT id, first_name, last_name, username FROM users
     WHERE role = 'specialist' AND status = 'active' AND community_id = ? ORDER BY last_name, first_name`
  ).bind(zone.community_id).all();
  return json({ suggested, community });
});

async function readKill(env, user, body) {
  const animal_class = body.animal_class;
  if (!CLASS_KEYS.includes(animal_class)) fail(400, 'Bitte angeben, was erlegt wurde');
  const shotAt = new Date(body.shot_at || '');
  if (isNaN(shotAt)) fail(400, 'Datum und Uhrzeit fehlen');
  if (shotAt.getTime() > Date.now() + 5 * 60000) fail(400, 'Der Zeitpunkt liegt in der Zukunft');
  const zone = await zoneInScope(env, user, id(body.zone_id, 'Zone'));
  const shooterId = id(body.shooter_id, 'Schütze');
  const shooter = await env.DB.prepare("SELECT id, community_id FROM users WHERE id = ? AND role = 'specialist'").bind(shooterId).first();
  if (!shooter) fail(400, 'Bitte einen Schützen auswählen');
  const inOuting = await outingMatch(env, shooterId, zone.id, shotAt.toISOString());
  if (!inOuting && shooter.community_id !== zone.community_id)
    fail(400, 'Der Schütze gehört nicht zur Gemeinde dieser Zone und war laut Protokoll nicht dort unterwegs');
  const shots = Number(body.shots);
  if (!Number.isInteger(shots) || shots < 1 || shots > 30) fail(400, 'Anzahl der Schüsse ist ungültig');
  if (body.distance_m === '' || body.distance_m == null) fail(400, 'Bitte die Distanz des Schusses eintragen');
  const distance = Number(body.distance_m);
  if (!Number.isInteger(distance) || distance < 1 || distance > 1000) fail(400, 'Distanz ist ungültig (1–1000 m)');
  const companions = {};
  for (const k of COMPANION_KEYS) {
    const n = Number(body.companions?.[k] || 0);
    if (!Number.isInteger(n) || n < 0 || n > 200) fail(400, 'Begleitung ist ungültig');
    if (n) companions[k] = n;
  }
  if (!Object.keys(companions).length && body.no_companions !== true)
    fail(400, 'Bitte die Begleitung des Stücks erfassen oder „Ohne Begleitung“ ankreuzen');
  const biometrics = {};
  for (const [key, label, unit, max] of (await getBiometrics(env))[animal_class]) {
    const v = body.biometrics?.[key];
    if (unit === 'bool') { biometrics[key] = !!v; continue; }
    if (v === '' || v == null) fail(400, `Bitte „${label}“ eintragen`);
    const n = Number(String(v).replace(',', '.'));
    if (!isFinite(n) || n < 0 || n > max) fail(400, `${label} ist ungültig`);
    biometrics[key] = n;
  }
  let shotReportId = null, shotLoc = null;
  if (body.shot_report_id) {
    shotReportId = id(body.shot_report_id, 'Schussmeldung');
    const sr = await env.DB.prepare(
      `SELECT s.id, s.lat, s.lng, ci.area_id FROM shot_reports s LEFT JOIN zones z ON z.id = s.zone_id LEFT JOIN communities cm ON cm.id = z.community_id
       LEFT JOIN circles ci ON ci.id = cm.circle_id WHERE s.id = ?`
    ).bind(shotReportId).first();
    if (!sr) fail(400, 'Schussmeldung existiert nicht');
    if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(sr.area_id)) fail(403, 'Schussmeldung liegt nicht in Ihrem Gebiet');
    if (sr.lat != null) shotLoc = sr;
  }
  // Standort: entweder der vom Schützen mit der Schussmeldung gesendete (Ort = freiwillige Notiz) oder selbst eingetragen (Ort Pflicht)
  const useShotLoc = body.use_shot_location === true && !!shotLoc;
  const wrong = !!body.wrong_kill;
  const price = calcPrice(await getPrices(env), animal_class, wrong, biometrics.gewicht);
  const lat = useShotLoc ? shotLoc.lat : body.lat == null || body.lat === '' ? null : Number(body.lat);
  const lng = useShotLoc ? shotLoc.lng : body.lng == null || body.lng === '' ? null : Number(body.lng);
  if ((lat != null && !(Math.abs(lat) <= 90)) || (lng != null && !(Math.abs(lng) <= 180))) fail(400, 'Koordinaten sind ungültig');
  return {
    animal_class, shot_at: shotAt.toISOString(), zone_id: zone.id, shooter_id: shooterId, in_outing: inOuting ? 1 : 0,
    location: useShotLoc ? String(body.location ?? '').trim().slice(0, 200) : text(body.location, 'Ort', { max: 200 }), lat, lng, shots, distance_m: distance,
    companions: JSON.stringify(companions), biometrics: JSON.stringify(biometrics),
    shot_report_id: shotReportId,
    wrong_kill: wrong ? 1 : 0, price_per_kg: price.per_kg, vat_percent: price.vat, price_net: price.net, price_gross: price.gross,
  };
}

const KILL_COLS = ['animal_class', 'shot_at', 'zone_id', 'shooter_id', 'in_outing', 'location', 'lat', 'lng', 'shots', 'distance_m', 'companions', 'biometrics',
  'wrong_kill', 'price_per_kg', 'vat_percent', 'price_net', 'price_gross', 'shot_report_id'];

route('POST', '/api/kills', { roles: STAFF }, async ({ env, user, body }) => {
  const k = await readKill(env, user, body);
  let r;
  try {
    r = await env.DB.prepare(
      `INSERT INTO kills (${KILL_COLS.join(', ')}, recorded_by) VALUES (${KILL_COLS.map(() => '?').join(', ')}, ?)`
    ).bind(...KILL_COLS.map((c) => k[c]), user.id).run();
  } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'Diese Schussmeldung ist bereits mit einem anderen Abschuss verknüpft');
    throw e;
  }
  return json({ id: r.meta.last_row_id }, 201);
});

async function killInScope(env, user, killId) {
  const k = await env.DB.prepare(KILL_SELECT + ' WHERE k.id = ?').bind(killId).first();
  if (!k) fail(404, 'Abschuss nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(k.area_id)) fail(403, 'Keine Berechtigung');
  return k;
}

route('PUT', '/api/kills/:id', { roles: STAFF }, async ({ env, user, body, params }) => {
  await killInScope(env, user, params.id);
  const k = await readKill(env, user, body);
  try {
    await env.DB.prepare(
      `UPDATE kills SET ${KILL_COLS.map((c) => c + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`
    ).bind(...KILL_COLS.map((c) => k[c]), params.id).run();
  } catch (e) {
    if (isConstraint(e, 'UNIQUE')) fail(409, 'Diese Schussmeldung ist bereits mit einem anderen Abschuss verknüpft');
    throw e;
  }
  return json({ ok: true });
});

route('DELETE', '/api/kills/:id', { roles: STAFF }, async ({ env, user, params }) => {
  const k = await killInScope(env, user, params.id);
  // verknüpfte Schussmeldung wird mit dem Abschuss entfernt
  await env.DB.batch([
    env.DB.prepare('DELETE FROM kills WHERE id = ?').bind(params.id),
    ...(k.shot_report_id ? [env.DB.prepare('DELETE FROM shot_reports WHERE id = ?').bind(k.shot_report_id)] : []),
  ]);
  return json({ ok: true });
});

route('GET', '/api/kills/:id', { roles: STAFF }, async ({ env, user, params }) =>
  json({ kill: parseKill(await killInScope(env, user, params.id)) }));

// Liste für Ranger/Admin in einem Zeitraum
route('GET', '/api/kills', { roles: STAFF }, async ({ env, user, url }) => {
  const from = new Date(url.searchParams.get('from') || '');
  const to = new Date(url.searchParams.get('to') || '');
  if (isNaN(from) || isNaN(to) || to <= from) fail(400, 'Ungültiger Zeitraum');
  const args = [from.toISOString(), to.toISOString()];
  const sql = KILL_SELECT + ' WHERE k.shot_at >= ? AND k.shot_at < ?' + scopeFilter(user, args) + ' ORDER BY k.shot_at DESC';
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return json({ kills: results.map(parseKill) });
});

// Eigene Abschüsse des Entnahmespezialisten
route('GET', '/api/kills/mine', { roles: ['specialist'] }, async ({ env, user }) => {
  const { results } = await env.DB.prepare(KILL_SELECT + ' WHERE k.shooter_id = ? ORDER BY k.shot_at DESC').bind(user.id).all();
  return json({ kills: results.map(parseKill) });
});

/* ---------- Preise (Admin) ---------- */

const PRICE_KEYS = { tier: 'price_tier', other: 'price_other', wrong: 'price_wrong', vat: 'vat_percent' };

async function getPrices(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('price_tier', 'price_other', 'price_wrong', 'vat_percent')").all();
  const m = Object.fromEntries(results.map((r) => [r.key, Number(r.value)]));
  return { tier: m.price_tier ?? null, other: m.price_other ?? null, wrong: m.price_wrong ?? null, vat: m.vat_percent ?? null };
}

const round2 = (n) => Math.round(n * 100) / 100;
function calcPrice(prices, cls, wrong, kg) {
  const perKg = wrong ? prices.wrong : cls === 'tier' ? prices.tier : prices.other;
  if (perKg == null || kg == null || !isFinite(kg)) return { per_kg: perKg ?? null, vat: prices.vat ?? null, net: null, gross: null };
  const net = round2(kg * perKg);
  const vat = prices.vat ?? 0;
  return { per_kg: perKg, vat, net, gross: round2(net * (1 + vat / 100)) };
}

route('GET', '/api/settings/prices', { roles: STAFF }, async ({ env }) => json({ prices: await getPrices(env) }));

route('PUT', '/api/settings/prices', { roles: ADMIN }, async ({ env, body }) => {
  const stmts = [];
  for (const [k, key] of Object.entries(PRICE_KEYS)) {
    const raw = body[k];
    if (raw === '' || raw == null) { stmts.push(env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key)); continue; }
    const n = Number(String(raw).replace(',', '.'));
    if (!isFinite(n) || n < 0 || n > (k === 'vat' ? 100 : 10000)) fail(400, 'Ungültiger Wert');
    stmts.push(env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(n)));
  }
  await env.DB.batch(stmts);
  return json({ prices: await getPrices(env) });
});

/* ---------- Sperre ---------- */

// Sperre in ganzen Kalendertagen (Europe/Rome): der heutige Tag zählt als erster Sperrtag,
// banned_until ist 0:00 Uhr des ersten freien Tages.
const dayNum = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5;
function romeMidnight(ymd) {
  const t = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));
  return new Date(t - localParts(new Date(t)).hour * 3600e3); // Rom ist UTC+1 bzw. +2
}
function addDays(ymd, n) {
  return new Date((dayNum(ymd) + n) * 864e5).toISOString().slice(0, 10);
}
function banInfo(u) {
  if (u.banned) return { permanent: true };
  if (u.banned_until && Date.parse(u.banned_until) > Date.now()) {
    const freeDay = localParts(new Date(u.banned_until)).date;
    return { permanent: false, until: u.banned_until, free_from: freeDay, days: dayNum(freeDay) - dayNum(localParts(new Date()).date) };
  }
  return null;
}

route('POST', '/api/specialists/:id/ban', { roles: STAFF }, async ({ env, user, body, params }) => {
  const s = await env.DB.prepare(SPECIALIST_SELECT + ' AND u.id = ?').bind(params.id).first();
  if (!s) fail(404, 'Entnahmespezialist nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(s.area_id))
    fail(403, 'Dieser Entnahmespezialist liegt nicht in Ihrem Zuständigkeitsbereich');
  let banned = 0, until = null;
  if (body.mode === 'permanent') banned = 1;
  else if (body.mode === 'days') {
    const d = Number(body.days);
    if (!Number.isInteger(d) || d < 1 || d > 3650) fail(400, 'Bitte eine Anzahl Tage zwischen 1 und 3650 angeben');
    until = romeMidnight(addDays(localParts(new Date()).date, d)).toISOString();
  } else if (body.mode !== 'none') fail(400, 'Ungültige Auswahl');
  await env.DB.prepare("UPDATE users SET banned = ?, banned_until = ?, updated_at = datetime('now') WHERE id = ?").bind(banned, until, params.id).run();
  return json({ ok: true });
});

/* ---------- Körpermaße je Wildart (Admin) ---------- */

async function getBiometrics(env) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'biometrics'").first();
  if (!r) return BIOMETRICS;
  try {
    const b = JSON.parse(r.value);
    return Object.fromEntries(CLASS_KEYS.map((k) => [k, Array.isArray(b[k]) ? b[k] : BIOMETRICS[k]]));
  } catch { return BIOMETRICS; }
}

route('PUT', '/api/settings/biometrics', { roles: ADMIN }, async ({ env, body }) => {
  const input = body.biometrics;
  if (!input || typeof input !== 'object') fail(400, 'Ungültige Daten');
  const out = {};
  for (const [cls, clsLabel] of KILL_CLASSES) {
    const list = input[cls];
    if (!Array.isArray(list) || list.length > 40) fail(400, `Felder für ${clsLabel} sind ungültig`);
    const seen = new Set();
    out[cls] = list.map((f) => {
      const key = String(f.key || '');
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(key) || seen.has(key)) fail(400, `Ungültiges oder doppeltes Feld bei ${clsLabel}`);
      seen.add(key);
      const label = text(f.label, `Bezeichnung (${clsLabel})`, { max: 60 });
      if (f.type === 'bool') return [key, label, 'bool'];
      const unit = text(f.unit, 'Einheit', { required: false, max: 15 }) || '';
      const max = Number(f.max);
      if (!isFinite(max) || max <= 0 || max > 1e6) fail(400, `Maximalwert bei „${label}“ ist ungültig`);
      return [key, label, unit, max];
    });
    const g = out[cls].find(([k]) => k === 'gewicht');
    if (!g || g[2] === 'bool') fail(400, `${clsLabel}: Das Feld „Gewicht“ wird für den Preis benötigt und muss eine Zahl bleiben`);
  }
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('biometrics', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(out)).run();
  return json({ biometrics: out });
});

route('DELETE', '/api/settings/biometrics', { roles: ADMIN }, async ({ env }) => {
  await env.DB.prepare("DELETE FROM settings WHERE key = 'biometrics'").run();
  return json({ biometrics: BIOMETRICS });
});

/* ---------- Schusszeit ---------- */

async function shootCfg(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('shoot_start_before', 'shoot_end_offset')").all();
  const m = Object.fromEntries(results.map((r) => [r.key, Number(r.value)]));
  return { startBefore: m.shoot_start_before ?? 60, endOffset: m.shoot_end_offset ?? 60 };
}

// Schusszeit heute für das Gebiet des Entnahmespezialisten
async function userWindow(env, user) {
  const a = await env.DB.prepare(
    `SELECT a.sun_offset FROM communities cm JOIN circles ci ON ci.id = cm.circle_id JOIN areas a ON a.id = ci.area_id WHERE cm.id = ?`
  ).bind(user.community_id).first();
  if (!a) return null;
  const cfg = await shootCfg(env);
  return shootingWindow(romeToday(), a.sun_offset, cfg.startBefore, cfg.endOffset);
}

// Offene Entnahmen, deren Schusszeit (am Tag des Beginns) vorbei ist, automatisch beenden
async function closeExpired(env) {
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.started_at, a.sun_offset FROM outings o
     JOIN zones z ON z.id = o.zone_id JOIN communities cm ON cm.id = z.community_id
     JOIN circles ci ON ci.id = cm.circle_id JOIN areas a ON a.id = ci.area_id
     WHERE o.ended_at IS NULL`
  ).all();
  if (!results.length) return 0;
  const cfg = await shootCfg(env);
  const now = Date.now();
  const stmts = [];
  for (const o of results) {
    const w = shootingWindow(romeParts(new Date(o.started_at)).date, o.sun_offset, cfg.startBefore, cfg.endOffset);
    if (Date.parse(w.end_at) <= now) {
      const end = Date.parse(w.end_at) > Date.parse(o.started_at) ? w.end_at : o.started_at;
      stmts.push(env.DB.prepare('UPDATE outings SET ended_at = ?, auto_ended = 1 WHERE id = ? AND ended_at IS NULL').bind(end, o.id));
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return stmts.length;
}

route('GET', '/api/settings/shooting', { roles: STAFF }, async ({ env }) => {
  const cfg = await shootCfg(env);
  const { results: areas } = await env.DB.prepare('SELECT id, name, sun_offset FROM areas ORDER BY name').all();
  const today = romeToday();
  return json({
    start_before: cfg.startBefore, end_offset: cfg.endOffset,
    areas: areas.map((a) => ({ ...a, today: shootingWindow(today, a.sun_offset, cfg.startBefore, cfg.endOffset) })),
  });
});

route('PUT', '/api/settings/shooting', { roles: ADMIN }, async ({ env, body }) => {
  const sb = Number(body.start_before), eo = Number(body.end_offset);
  if (!Number.isInteger(sb) || sb < 0 || sb > 240) fail(400, 'Beginn: bitte 0 bis 240 Minuten');
  if (!Number.isInteger(eo) || eo < -240 || eo > 240) fail(400, 'Ende: bitte −240 bis +240 Minuten');
  const stmts = [
    env.DB.prepare("INSERT INTO settings (key, value) VALUES ('shoot_start_before', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(sb)),
    env.DB.prepare("INSERT INTO settings (key, value) VALUES ('shoot_end_offset', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(eo)),
  ];
  for (const a of body.areas || []) {
    const off = Number(a.sun_offset);
    if (!Number.isInteger(off) || off < -60 || off > 60) fail(400, 'Korrektur: bitte −60 bis +60 Minuten');
    stmts.push(env.DB.prepare('UPDATE areas SET sun_offset = ? WHERE id = ?').bind(off, id(a.id, 'Gebiet')));
  }
  await env.DB.batch(stmts);
  return json({ ok: true });
});

/* ---------- Push-Benachrichtigungen ---------- */

async function getVapid(env) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = 'vapid'").first();
  if (r) return JSON.parse(r.value);
  const v = await generateVapid(); // wird einmalig im Worker erzeugt und nie ausgegeben (nur der öffentliche Teil)
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)").bind(JSON.stringify(v)).run();
  return JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key = 'vapid'").first()).value);
}

// An alle Abos der angegebenen Benutzer senden; ungültige Abos werden gelöscht. Liefert Anzahl Zustellungen.
async function pushToUsers(env, url, userIds, payload) {
  if (!userIds.length) return 0;
  const { results: subs } = await env.DB.prepare(
    `SELECT * FROM push_subscriptions WHERE user_id IN (${userIds.map(() => '?').join(',')})`
  ).bind(...userIds).all();
  if (!subs.length) return 0;
  const vapid = await getVapid(env);
  const res = await Promise.allSettled(subs.map((s) => sendPush(s, payload, vapid, url.origin)));
  const gone = [];
  let ok = 0;
  res.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value >= 200 && r.value < 300) ok++;
    else if (r.status === 'fulfilled' && (r.value === 404 || r.value === 410)) gone.push(subs[i].id);
    else console.error('Push fehlgeschlagen', subs[i].endpoint.slice(0, 60), r.status === 'fulfilled' ? r.value : r.reason);
  });
  if (gone.length) await env.DB.prepare(`DELETE FROM push_subscriptions WHERE id IN (${gone.map(() => '?').join(',')})`).bind(...gone).run();
  return ok;
}

route('GET', '/api/push/key', { roles: ALL }, async ({ env }) => json({ publicKey: (await getVapid(env)).publicKey }));

route('POST', '/api/push/subscribe', { roles: STAFF }, async ({ env, user, body, request }) => {
  const endpoint = text(body.endpoint, 'Endpoint', { max: 1000 });
  if (!/^https:\/\//.test(endpoint)) fail(400, 'Ungültiges Push-Abo');
  const p256dh = text(body.keys?.p256dh, 'Schlüssel', { max: 200 });
  const auth = text(body.keys?.auth, 'Schlüssel', { max: 100 });
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`
  ).bind(user.id, endpoint, p256dh, auth, (request.headers.get('user-agent') || '').slice(0, 200)).run();
  return json({ ok: true });
});

route('POST', '/api/push/unsubscribe', { roles: STAFF }, async ({ env, user, body }) => {
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(user.id, String(body.endpoint || '')).run();
  return json({ ok: true });
});

route('POST', '/api/push/status', { roles: STAFF }, async ({ env, user, body }) => {
  const r = await env.DB.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(user.id, String(body.endpoint || '')).first();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').bind(user.id).first();
  return json({ subscribed: !!r, devices: n.n });
});

route('POST', '/api/push/test', { roles: STAFF }, async ({ env, user, url }) => {
  const sent = await pushToUsers(env, url, [user.id], {
    title: 'Parkapp – Test', body: 'Push-Benachrichtigungen funktionieren auf diesem Gerät.', url: '/#/entnahmen', tag: 'test',
  });
  if (!sent) fail(400, 'Keine Benachrichtigung zugestellt – bitte Push auf diesem Gerät neu aktivieren.');
  return json({ sent });
});

/* ---------- Schuss melden ---------- */

route('POST', '/api/shots', { roles: ['specialist'] }, async ({ env, user, body, url }) => {
  await closeExpired(env);
  const active = await activeOuting(env, user.id);
  if (!active) fail(400, 'Eine Schussmeldung ist nur während einer laufenden Entnahme möglich.');
  const last = await env.DB.prepare('SELECT created_at FROM shot_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').bind(user.id).first();
  if (last && Date.now() - Date.parse(last.created_at) < 60000) fail(429, 'Du hast gerade eben schon einen Schuss gemeldet.');
  let lat = null, lng = null, acc = null;
  if (body.lat != null && body.lng != null) {
    lat = Number(body.lat); lng = Number(body.lng); acc = body.accuracy == null ? null : Math.round(Number(body.accuracy));
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) { lat = lng = acc = null; }
  }
  const now = new Date().toISOString();
  const ins = await env.DB.prepare(
    'INSERT INTO shot_reports (user_id, outing_id, zone_id, lat, lng, accuracy, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(user.id, active.id, active.zone_id, lat, lng, acc, now).run();

  // Zuständige Ranger: aktive Ranger des Gebiets der Zone
  const { results: rangers } = await env.DB.prepare(
    `SELECT u.id, u.first_name, u.last_name, u.phone FROM users u JOIN ranger_areas ra ON ra.user_id = u.id
     WHERE u.role = 'ranger' AND u.status = 'active' AND ra.area_id = ? ORDER BY u.last_name`
  ).bind(active.area_id).all();
  const t = romeParts(new Date(now));
  const time = `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
  const where = lat != null ? `Standort: ${lat.toFixed(5)}, ${lng.toFixed(5)}${acc ? ` (±${acc} m)` : ''}` : 'Standort nicht verfügbar';
  const sent = await pushToUsers(env, url, rangers.map((r) => r.id), {
    title: `Schuss gemeldet – ${user.first_name} ${user.last_name}`,
    body: `${active.zone_name} (${active.community_name}) · ${time} Uhr\n${where}`,
    url: lat != null ? `https://www.google.com/maps?q=${lat},${lng}` : '/#/entnahmen',
    tag: `shot-${ins.meta.last_row_id}`,
  });
  await env.DB.prepare('UPDATE shot_reports SET notified = ? WHERE id = ?').bind(sent, ins.meta.last_row_id).run();
  return json({ ok: true, sent, rangers: rangers.map((r) => ({ name: `${r.first_name} ${r.last_name}`, phone: r.phone })) }, 201);
});

// Schussmeldungen für Ranger/Admin (Zeitraum, eigenes Gebiet)
route('GET', '/api/shots', { roles: STAFF }, async ({ env, user, url }) => {
  const from = new Date(url.searchParams.get('from') || '');
  const to = new Date(url.searchParams.get('to') || '');
  if (isNaN(from) || isNaN(to) || to <= from) fail(400, 'Ungültiger Zeitraum');
  const args = [from.toISOString(), to.toISOString()];
  const sql = `SELECT s.id, s.lat, s.lng, s.accuracy, s.created_at, s.notified, u.id AS user_id, u.first_name, u.last_name, u.phone,
         s.zone_id, z.name AS zone_name, cm.name AS community_name, a.id AS area_id, a.name AS area_name,
         (SELECT k.id FROM kills k WHERE k.shot_report_id = s.id) AS kill_id
    FROM shot_reports s JOIN users u ON u.id = s.user_id
    LEFT JOIN zones z ON z.id = s.zone_id LEFT JOIN communities cm ON cm.id = z.community_id
    LEFT JOIN circles ci ON ci.id = cm.circle_id LEFT JOIN areas a ON a.id = ci.area_id
    WHERE s.created_at >= ? AND s.created_at < ?` + scopeFilter(user, args) + ' ORDER BY s.created_at DESC';
  const { results } = await env.DB.prepare(sql).bind(...args).all();
  return json({ shots: results });
});

// Schussmeldung entfernen (Ranger: eigenes Gebiet, Admin: alle) – nicht, solange ein Abschuss damit verknüpft ist
route('DELETE', '/api/shots/:id', { roles: STAFF }, async ({ env, user, params }) => {
  const x = await env.DB.prepare(
    `SELECT s.id, ci.area_id, (SELECT k.id FROM kills k WHERE k.shot_report_id = s.id) AS kill_id
     FROM shot_reports s LEFT JOIN zones z ON z.id = s.zone_id LEFT JOIN communities cm ON cm.id = z.community_id
     LEFT JOIN circles ci ON ci.id = cm.circle_id WHERE s.id = ?`
  ).bind(params.id).first();
  if (!x) fail(404, 'Schussmeldung nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(x.area_id)) fail(403, 'Keine Berechtigung');
  if (x.kill_id) fail(409, 'Diese Schussmeldung ist mit einem Abschuss verknüpft. Bitte zuerst im Abschuss die Verknüpfung lösen.');
  await env.DB.prepare('DELETE FROM shot_reports WHERE id = ?').bind(params.id).run();
  return json({ ok: true });
});

route('GET', '/api/shots/:id', { roles: STAFF }, async ({ env, user, params }) => {
  const x = await env.DB.prepare(
    `SELECT s.id, s.lat, s.lng, s.accuracy, s.created_at, s.zone_id, u.id AS user_id, u.first_name, u.last_name,
            z.name AS zone_name, cm.name AS community_name, ci.area_id,
            (SELECT k.id FROM kills k WHERE k.shot_report_id = s.id) AS kill_id
     FROM shot_reports s JOIN users u ON u.id = s.user_id LEFT JOIN zones z ON z.id = s.zone_id
     LEFT JOIN communities cm ON cm.id = z.community_id LEFT JOIN circles ci ON ci.id = cm.circle_id WHERE s.id = ?`
  ).bind(params.id).first();
  if (!x) fail(404, 'Schussmeldung nicht gefunden');
  if (user.role === 'ranger' && !(await rangerAreaIds(env, user.id)).includes(x.area_id)) fail(403, 'Keine Berechtigung');
  return json({ shot: x });
});
