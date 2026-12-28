// The sign-in check and page serving, shared by server.js (your computer) and api/index.js (Vercel).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SESSION_HOURS = 8;
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60 * 1000;
const tries = new Map(); // on Vercel this is per instance, so also use a long password

// Only these can ever be requested. Everything else, including .env, returns 404.
const FILES = {
  '/': ['views/index.html', 'text/html', true],
  '/courses-data.js': ['views/courses-data.js', 'text/javascript', true],
  '/login': ['views/login.html', 'text/html', false],
  '/login.html': ['views/login.html', 'text/html', false],
  '/logo.png': ['public/logo.png', 'image/png', false],
};

function settings() {
  const { LOGIN_EMAIL = '', LOGIN_PASSWORD = '', SESSION_SECRET = '', VERCEL } = process.env;
  const emails = LOGIN_EMAIL.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  let problem = '';
  if (!emails.length || LOGIN_PASSWORD.length < 12 || LOGIN_PASSWORD.startsWith('change-me')) {
    problem = 'Set LOGIN_EMAIL and a LOGIN_PASSWORD of at least 12 characters.';
  } else if (VERCEL && (SESSION_SECRET.length < 32 || SESSION_SECRET.startsWith('change-me'))) {
    problem = 'Set SESSION_SECRET to at least 32 random characters.';
  }
  return { emails, password: LOGIN_PASSWORD, secret: SESSION_SECRET, problem };
}

// Without SESSION_SECRET (local only) a new one is made at each start.
const fallbackSecret = crypto.randomBytes(32).toString('hex');
// The password is part of the signing key, so changing it signs everyone out.
const sign = (value) => {
  const { secret, password } = settings();
  return crypto.createHmac('sha256', (secret || fallbackSecret) + password).update(value).digest('hex');
};
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));

function signedIn(req) {
  const m = /(?:^|;\s*)session=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
  return !!m && Number(m[1]) > Date.now() && same(m[2], sign(m[1]));
}
function cookie(req, value, seconds) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}`;
}
function send(res, status, type, body, extra = {}) {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  });
  res.end(body);
}
const fail = (res, status, error) => send(res, status, 'application/json', JSON.stringify({ error }));

// Vercel reads the request body for us; a plain Node server does not.
function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body !== undefined) return resolve(typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : JSON.parse(String(req.body)));
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 2000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
  });
}

async function login(req, res) {
  const { emails, password: expected } = settings();
  const ip = (process.env.VERCEL && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress;
  const t = tries.get(ip);
  if (t && t.count >= MAX_TRIES && Date.now() < t.until) {
    console.log('Sign-in blocked: too many attempts.');
    return fail(res, 429, 'Too many attempts. Try again in 15 minutes.');
  }
  let email = '', password = '';
  try { ({ email = '', password = '' } = await readBody(req)); } catch { return fail(res, 400, 'Invalid request.'); }
  const emailOk = emails.includes(String(email).trim().toLowerCase());
  const passwordOk = same(String(password), expected);
  if (!emailOk || !passwordOk) {
    const count = t && Date.now() < t.until ? t.count + 1 : 1;
    tries.set(ip, { count, until: Date.now() + LOCK_MS });
    console.log('Sign-in failed: ' + (!emailOk ? 'that email is not in LOGIN_EMAIL' : 'the password does not match LOGIN_PASSWORD'));
    return fail(res, 401, 'Wrong email or password.');
  }
  tries.delete(ip);
  console.log('Sign-in succeeded');
  const expires = String(Date.now() + SESSION_HOURS * 3600 * 1000);
  send(res, 200, 'application/json', '{}', { 'Set-Cookie': cookie(req, `${expires}.${sign(expires)}`, SESSION_HOURS * 3600) });
}

async function handler(req, res) {
  const { problem } = settings();
  if (problem) { console.error(problem); return send(res, 500, 'text/plain', problem); }
  // On Vercel, vercel.json passes the requested address in ?path=
  const parsed = new URL(req.url, 'http://localhost');
  const url = (process.env.VERCEL && parsed.searchParams.get('path')) || parsed.pathname;

  if (req.method === 'POST' && url === '/login') return login(req, res);
  if (req.method === 'POST' && url === '/logout') return send(res, 200, 'application/json', '{}', { 'Set-Cookie': cookie(req, '', 0) });
  if (url === '/session') return send(res, signedIn(req) ? 204 : 401, 'text/plain', '');
  const file = Object.hasOwn(FILES, url) && FILES[url];
  if (req.method !== 'GET' || !file) return send(res, 404, 'text/plain', 'Not found');
  const [name, type, isPrivate] = file;
  if (isPrivate && !signedIn(req)) return send(res, 302, 'text/plain', '', { Location: '/login' });
  fs.readFile(path.join(ROOT, name), (err, data) =>
    err ? send(res, 404, 'text/plain', 'Not found') : send(res, 200, type, data));
}

module.exports = { handler, settings };
