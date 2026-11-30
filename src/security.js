import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
const SESSION_SECONDS = 60 * 60 * 12;

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verifyPassword(password, encoded) {
  const [scheme, salt, expected] = String(encoded || '').split('$');
  if (scheme !== 'scrypt' || !salt || !expected) return false;
  const actual = scryptSync(password, salt, 64);
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}
export function sha256(value) { return createHash('sha256').update(value).digest('hex'); }
export function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}
export function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(24).toString('base64url');
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  db.prepare('INSERT INTO sessions(token_hash, csrf_token, user_id, expires_at) VALUES (?, ?, ?, ?)').run(sha256(token), csrf, userId, expiresAt);
  return { token, csrf, expiresAt };
}
export function getSession(db, request) {
  const token = parseCookies(request.headers.cookie || '').sid;
  if (!token) return null;
  const row = db.prepare(`SELECT s.token_hash, s.csrf_token, s.expires_at, u.id, u.name, u.email, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`)
    .get(sha256(token), Math.floor(Date.now() / 1000));
  if (!row) return null;
  return { session: { tokenHash: row.token_hash, csrf: row.csrf_token, expiresAt: row.expires_at }, user: { id: row.id, name: row.name, email: row.email, role: row.role } };
}
export function csrfIsValid(request, session) {
  const header = request.headers['x-csrf-token'];
  const cookie = parseCookies(request.headers.cookie || '').csrf;
  if (!header || !cookie || !session) return false;
  const a = Buffer.from(String(header)); const b = Buffer.from(String(cookie)); const c = Buffer.from(String(session.csrf));
  return a.length === b.length && a.length === c.length && timingSafeEqual(a, b) && timingSafeEqual(a, c);
}
export function sessionCookies(session, production = false) {
  const secure = production ? '; Secure' : '';
  return [
    `sid=${encodeURIComponent(session.token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}${secure}`,
    `csrf=${encodeURIComponent(session.csrf)}; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}${secure}`,
  ];
}
export function clearSessionCookies(production = false) {
  const secure = production ? '; Secure' : '';
  return [`sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`, `csrf=; SameSite=Strict; Path=/; Max-Age=0${secure}`];
}
