// פורום צמיחה: השרת (Cloudflare Worker + D1)
// צריך חיבור D1 בשם DB. הטבלאות נוצרות לבד בפעם הראשונה.
// צריך גם חיבור Workers AI בשם AI, לבדיקה האוטומטית. בלעדיו כל תוכן ממתין לאישור מנהל.
// אימות טלפון (אופציונלי): שני Secrets בשם VERIFY_PHONE (מספר המערכת בימות המשיח) ו-YEMOT_SECRET (סיסמה שאתם בוחרים).
// אופציונלי: משתנה GOOGLE_CLIENT_ID (מזהה לקוח מגוגל, לא סוד) מפעיל "התחברות עם גוגל".
// אופציונלי: משתנה ALLOWED_ORIGIN (למשל https://name.github.io) כדי שרק האתר שלך יוכל לפנות לשרת מדפדפן.
// אופציונלי: משתנה SITE_URL, כתובת הפורום עצמו (קישורים אליה לא ממתינים לאישור).

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash TEXT NOT NULL, salt TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, blocked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS topics (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    tag TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', idea_id INTEGER, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, last_activity INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS topics_list ON topics (type, deleted, last_activity)`,
  `CREATE INDEX IF NOT EXISTS topics_idea ON topics (idea_id)`,
  `CREATE TABLE IF NOT EXISTS replies (id INTEGER PRIMARY KEY AUTOINCREMENT, topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    body TEXT NOT NULL, created_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS replies_topic ON replies (topic_id, deleted)`,
  `CREATE TABLE IF NOT EXISTS likes (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, actor_id INTEGER NOT NULL,
    type TEXT NOT NULL, topic_id INTEGER NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, is_read, id)`,
  `CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL,
    body TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS messages_to ON messages (to_id, is_read)`,
  `CREATE INDEX IF NOT EXISTS messages_from ON messages (from_id, to_id)`,
  // מי צופה עכשיו בכל נושא
  `CREATE TABLE IF NOT EXISTS viewers (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS follows (follower_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (follower_id, user_id))`,
  `CREATE INDEX IF NOT EXISTS follows_user ON follows (user_id)`,
  `CREATE TABLE IF NOT EXISTS reply_likes (reply_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (reply_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS dislikes (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS reply_dislikes (reply_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (reply_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS rate (k TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS rate_k ON rate (k, created_at)`,
  `CREATE TABLE IF NOT EXISTS phone_codes (phone_hash TEXT PRIMARY KEY, code TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS user_phones (phone_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS warnings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, by_id INTEGER NOT NULL,
    reason TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS warnings_user ON warnings (user_id, seen)`,
  `CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, kind TEXT NOT NULL,
    target_id INTEGER NOT NULL, topic_id INTEGER NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open', handled_by INTEGER, handled_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS reports_open ON reports (status, kind, target_id)`,
  `CREATE TABLE IF NOT EXISTS uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL, created_at INTEGER NOT NULL, data TEXT NOT NULL)`,
  // תוכן שממתין לאישור. הוא נשמר בנפרד, ולכן לא יכול להופיע באתר לפני שאושר
  `CREATE TABLE IF NOT EXISTS pending (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, user_id INTEGER NOT NULL,
    data TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS pending_user ON pending (user_id)`,
  // מי כבר ראה את הכללים. נשמר רק גיבוב סודי של כתובת ה-IP, לא הכתובת
  `CREATE TABLE IF NOT EXISTS agreed_ips (ip_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`,
  // "אני על זה", "צריך", מעקב אחרי נושא ושמירה
  `CREATE TABLE IF NOT EXISTS claims (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS needs (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS topic_follows (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS saves (topic_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (topic_id, user_id))`,
  `CREATE INDEX IF NOT EXISTS topics_user ON topics (user_id, deleted)`,
  `CREATE INDEX IF NOT EXISTS replies_user ON replies (user_id, deleted)`,
  // אפליקציות ומכשירים מחוברים. מהמפתח ומהקודים נשמר רק גיבוב. כתובת ה-IP מוצגת רק לבעל החשבון, ונמחקת עם הניתוק
  `CREATE TABLE IF NOT EXISTS app_devices (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, device_id TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '', pass_check TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS app_devices_user ON app_devices (user_id)`,
  // קוד חד-פעמי מהדפדפן (kind = 'code') או קוד שמקלידים ממכשיר אחר (kind = 'user'). user_id ריק = עוד לא אושר
  `CREATE TABLE IF NOT EXISTS app_codes (code_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, challenge TEXT NOT NULL, device TEXT NOT NULL,
    user_id INTEGER, pass_check TEXT, expires_at INTEGER NOT NULL)`,
];

// עמודות שנוספו אחרי ההתקנה הראשונה. כשמשנים את מבנה המסד, מעלים את המספר.
const SCHEMA_VERSION = 14;
const MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN is_mod INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN blocked_until INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE users ADD COLUMN block_reason TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE topics ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE topics ADD COLUMN locked INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE topics ADD COLUMN deleted_at INTEGER',
  'ALTER TABLE topics ADD COLUMN deleted_by INTEGER',
  'ALTER TABLE uploads ADD COLUMN held INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN google_sub TEXT',
  'ALTER TABLE users ADD COLUMN avatar TEXT',
  'ALTER TABLE users ADD COLUMN cover TEXT',
  'ALTER TABLE users ADD COLUMN color TEXT',
  "ALTER TABLE users ADD COLUMN about TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE users ADD COLUMN views INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE topics ADD COLUMN solved_reply INTEGER',
  // סוג תגובה בנושא של תוכנה: '' רגילה, update עדכון גרסה, bug תקלה, fixed תקלה שתוקנה
  "ALTER TABLE replies ADD COLUMN kind TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN skills TEXT NOT NULL DEFAULT ''",
];

const TAGS = ['אתר', 'אפליקציה', 'תוכנה למחשב', 'תוסף', 'אחר'];
const PAGE_SIZE = 20;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

let schemaReady = false;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

const q = (env, sql, ...args) => (args.length ? env.DB.prepare(sql).bind(...args) : env.DB.prepare(sql));
const all = async (env, sql, ...args) => (await q(env, sql, ...args).all()).results;
const one = (env, sql, ...args) => q(env, sql, ...args).first();
const run = (env, sql, ...args) => q(env, sql, ...args).run();

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

function text(value, name, min, max) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length < min) fail(400, `${name}: צריך לפחות ${min} תווים`);
  if (s.length > max) fail(400, `${name}: אפשר עד ${max} תווים`);
  return s;
}

function link(value) {
  const s = text(value, 'קישור', 8, 500);
  let url;
  try { url = new URL(s); } catch { fail(400, 'הקישור לא תקין. הוא צריך להתחיל ב-https://'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail(400, 'הקישור צריך להתחיל ב-https://');
  return url.href;
}

async function limit(env, key, max, minutes) {
  const now = Date.now();
  // בדיקה ורישום בפנייה אחת למסד: השורה נרשמת רק אם עוד לא הגיעו למכסה
  const added = await run(env, `INSERT INTO rate (k, created_at)
    SELECT ?, ? WHERE (SELECT COUNT(*) FROM rate WHERE k = ? AND created_at > ?) < ?`, key, now, key, now - minutes * 60000, max);
  if (!added.meta.changes) fail(429, 'יותר מדי פעולות. נסה שוב בעוד כמה דקות');
  if (Math.random() < 0.01) await run(env, 'DELETE FROM rate WHERE created_at < ?', now - 86400000);
}

const publicUser = (u) => u && ({ username: u.username, isAdmin: !!u.is_admin, isMod: !!u.is_mod, google: !!u.google_sub });
// צוות הניהול: מנהלים ומנחים
const isStaff = (u) => !!u && !!(u.is_admin || u.is_mod);
// חסימה עם blocked_until = 0 היא ללא הגבלת זמן
const isBlocked = (u) => !!u.blocked && (!u.blocked_until || u.blocked_until > Date.now());

function blockMessage(u) {
  const until = u.blocked_until ? ` עד ${new Date(u.blocked_until).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}` : '';
  return `המשתמש חסום${until}${u.block_reason ? `. הסיבה: ${u.block_reason}` : ''}`;
}

async function prepareDatabase(env) {
  // בדרך כלל מספיקה שאילתה אחת. בהתקנה חדשה הטבלה עוד לא קיימת.
  const current = await one(env, "SELECT v FROM settings WHERE k = 'schema'").catch(() => null);
  if (Number(current?.v) >= SCHEMA_VERSION) return;
  await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
  for (const sql of MIGRATIONS) {
    try { await run(env, sql); } catch (error) { if (!/duplicate column/i.test(String(error && error.message))) throw error; }
  }
  // חשבון גוגל אחד שייך למשתמש אחד בלבד
  await run(env, 'CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users (google_sub)');
  await run(env, "INSERT OR IGNORE INTO settings (k, v) VALUES ('ip_salt', ?)", randomHex(16));
  // צפיית מנהל בהודעות פרטיות חלה רק על מה שנשלח אחרי שהמשתמשים קיבלו על כך הודעה
  await run(env, "INSERT OR IGNORE INTO settings (k, v) VALUES ('pm_since', ?)", String(Date.now()));
  await run(env, "INSERT OR REPLACE INTO settings (k, v) VALUES ('schema', ?)", String(SCHEMA_VERSION));
}
const bearer = (request) => (request.headers.get('Authorization') || '').replace(/^Bearer /, '');

const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'local';

async function currentUser(env, request) {
  const token = bearer(request);
  if (!token) return null;
  const hash = await sha256(token);
  const user = await one(env, `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`, hash, Date.now()) || await appUser(env, request, hash);
  if (!user || isBlocked(user)) return null;
  // "נראה לאחרונה" נשמר לכל היותר פעם ב-5 דקות, כדי לא לכתוב למסד בכל פנייה
  if (Date.now() - user.last_seen > 300000) await run(env, 'UPDATE users SET last_seen = ? WHERE id = ?', Date.now(), user.id);
  return user;
}

async function startSession(env, user) {
  const token = randomHex(32);
  await run(env, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    await sha256(token), user.id, Date.now() + SESSION_MS);
  return { token, user: publicUser(user) };
}

// הסיסמה עצמה לא נשלחת לשרת: הדפדפן שולח מפתח שנגזר ממנה (PBKDF2), והשרת שומר גיבוב שלו עם salt.
function authInput(body) {
  const username = text(body.username, 'שם משתמש', 2, 20);
  if (!/^[\p{L}\p{N}_-]+$/u.test(username)) fail(400, 'בשם משתמש מותר: אותיות, מספרים, מקף וקו תחתון (בלי רווחים)');
  if (typeof body.key !== 'string' || !/^[0-9a-f]{64}$/.test(body.key)) fail(400, 'סיסמה לא תקינה');
  return { username, key: body.key };
}

/* ---------- התחברות עם גוגל ---------- */

const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
let googleKeys = { at: 0, keys: [] };
const fromBase64Url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const jsonPart = (s) => JSON.parse(new TextDecoder().decode(fromBase64Url(s)));

async function googleKey(kid) {
  const age = Date.now() - googleKeys.at;
  if (age > 3600000 || (age > 60000 && !googleKeys.keys.some((k) => k.kid === kid))) {
    const response = await fetch(GOOGLE_CERTS);
    if (!response.ok) fail(502, 'לא הצלחנו לאמת מול גוגל. נסו שוב');
    googleKeys = { at: Date.now(), keys: (await response.json()).keys || [] };
  }
  return googleKeys.keys.find((k) => k.kid === kid);
}

// בודק שהאישור באמת נחתם בידי גוגל ושנועד לאתר הזה, ומחזיר את המזהה הקבוע של החשבון
async function googleSub(env, credential) {
  if (!env.GOOGLE_CLIENT_ID) fail(400, 'התחברות עם גוגל עוד לא הופעלה');
  const bad = 'האישור מגוגל לא תקין. נסו שוב';
  const [head, body, signature, extra] = String(credential || '').split('.');
  if (!signature || extra !== undefined) fail(400, bad);
  let header, claims, sig;
  try { header = jsonPart(head); claims = jsonPart(body); sig = fromBase64Url(signature); } catch { fail(400, bad); }
  const jwk = header.alg === 'RS256' && await googleKey(header.kid);
  if (!jwk) fail(400, bad);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signed = new TextEncoder().encode(`${head}.${body}`);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, signed);
  if (!ok || claims.aud !== env.GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)
    || !(claims.exp * 1000 > Date.now()) || typeof claims.sub !== 'string' || !claims.sub) fail(400, bad);
  return claims.sub;
}

async function ipHash(env, ip) {
  return sha256(`ip:${await getSetting(env, 'ip_salt', '')}:${env.YEMOT_SECRET || ''}:${ip}`);
}

/* ---------- חיבור אפליקציה לחשבון ---------- */

// האפליקציה מגרילה verifier ושולחת לדפדפן רק את הגיבוב שלו (challenge). את המפתח מקבל רק מי שמחזיק ב-verifier
const APP_MS = 90 * 24 * 60 * 60 * 1000; // חיבור שלא היה בשימוש 90 יום פג
const APP_CODE_MS = 5 * 60 * 1000;
const USER_CODE_MS = 10 * 60 * 1000;
// בלי אותיות וספרות שמתבלבלות: I, O, 0, 1. יש כאן 32 תווים, ולכן ההגרלה שווה לכולם
const USER_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const toBase64Url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const challengeOf = async (verifier) => toBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
// שינוי סיסמה מבטל את כל החיבורים, כי הערך הזה כבר לא יתאים
const passCheck = (user) => sha256(`app:${user.pass_hash}`);
// שם מכשיר בלי תווי בקרה וכיוון, כדי שאי אפשר יהיה להטעות בתצוגה
const cleanName = (value) => String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
const deviceName = (value) => text(cleanName(value).slice(0, 60), 'שם המחשב', 1, 60);
const userCodeHash = (value) => sha256(`user:${String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`);

function challengeInput(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) fail(400, 'בקשת החיבור לא תקינה. התחילו שוב מהיישום');
  return value;
}

// המשתמש של מפתח אפליקציה. app_id מסמן שזה לא חיבור מהדפדפן
async function appUser(env, request, hash) {
  const now = Date.now();
  const user = await one(env, `SELECT u.*, d.id AS app_id, d.pass_check AS app_pass, d.last_seen AS app_seen
    FROM app_devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ? AND d.last_seen > ?`, hash, now - APP_MS);
  if (!user || user.app_pass !== await passCheck(user)) return null;
  if (now - user.app_seen > 300000) await run(env, 'UPDATE app_devices SET last_seen = ?, ip = ? WHERE id = ?', now, clientIp(request), user.app_id);
  return user;
}

// אישור של קוד שהוקלד, וגם בדיקה שלו לפני האישור. הניסיונות מוגבלים, כדי שאי אפשר יהיה לנחש קוד של אחר
async function findUserCode(env, value, me, ip) {
  await limit(env, `app-code:${me.id}`, 10, 10);
  await limit(env, `app-code-ip:${await sha256(ip)}`, 30, 10);
  return (await one(env, "SELECT * FROM app_codes WHERE code_hash = ? AND kind = 'user' AND user_id IS NULL AND expires_at > ?",
    await userCodeHash(value), Date.now())) || fail(404, 'הקוד לא נמצא או שפג תוקפו. בדקו אותו, או בקשו ביישום קוד חדש');
}

async function appToken(env, body, ip) {
  await limit(env, `app-token:${await sha256(ip)}`, 1200, 10);
  const bad = 'הקוד לא תקין או שפג תוקפו. התחילו את ההתחברות מחדש';
  const verifier = typeof body.verifier === 'string' && body.verifier.length >= 32 && body.verifier.length <= 200 ? body.verifier : fail(400, bad);
  const typed = !!body.userCode;
  const hash = typed ? await userCodeHash(body.userCode) : await sha256(`code:${String(body.code || '')}`);
  if (typed) await limit(env, `app-poll:${hash}`, 400, 10);
  const row = (await one(env, 'SELECT * FROM app_codes WHERE code_hash = ? AND kind = ? AND expires_at > ?', hash, typed ? 'user' : 'code', Date.now())) || fail(400, bad);
  const matches = row.challenge === await challengeOf(verifier);
  if (typed) {
    // בלי ה-verifier הנכון לא מגלים כלום, וגם לא שורפים את הקוד
    if (!matches) fail(400, bad);
    if (!row.user_id) return { pending: true };
  }
  // חד-פעמי: רק מי שמחק את השורה ממשיך. קוד מהדפדפן נשרף גם בניסיון עם verifier שגוי
  if (!(await run(env, 'DELETE FROM app_codes WHERE code_hash = ?', hash)).meta.changes || !matches) fail(400, bad);
  const user = (await one(env, 'SELECT * FROM users WHERE id = ?', row.user_id)) || fail(400, bad);
  if (isBlocked(user)) fail(403, blockMessage(user));
  if (row.pass_check !== await passCheck(user)) fail(400, bad);
  const info = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : '');
  const deviceId = info(body.deviceId, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/).toUpperCase();
  const token = randomHex(32);
  const now = Date.now();
  // אותה התקנה שמתחברת שוב מחליפה את החיבור הקודם שלה
  await run(env, "DELETE FROM app_devices WHERE user_id = ? AND (last_seen <= ? OR (device_id != '' AND device_id = ?))", user.id, now - APP_MS, deviceId);
  await run(env, `INSERT INTO app_devices (user_id, token_hash, name, device_id, version, platform, ip, pass_check, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, user.id, await sha256(token), row.device, deviceId, info(body.version, /^[\w.+-]{1,20}$/),
    info(body.platform, /^[\w .-]{1,20}$/), ip, row.pass_check, now, now);
  return { token, user: publicUser(user) };
}

// נתיבי /api/app
async function appRoute(env, { method, arg, sub, me, ip, readBody, needUser, needBrowser }) {
  const now = Date.now();
  // קודים שפג תוקפם, וגם חיבורים ישנים (עם כתובת ה-IP שלהם)
  const purge = () => env.DB.batch([q(env, 'DELETE FROM app_codes WHERE expires_at <= ?', now), q(env, 'DELETE FROM app_devices WHERE last_seen <= ?', now - APP_MS)]);

  if (method === 'POST' && arg === 'authorize') {
    needBrowser();
    const body = await readBody();
    if (body.userCode) {
      const row = await findUserCode(env, body.userCode, me, ip);
      const done = await run(env, 'UPDATE app_codes SET user_id = ?, pass_check = ? WHERE code_hash = ? AND user_id IS NULL',
        me.id, await passCheck(me), row.code_hash);
      if (!done.meta.changes) fail(409, 'הקוד הזה כבר אושר');
      return { ok: true, device: row.device };
    }
    const challenge = challengeInput(body.challenge);
    const device = deviceName(body.device);
    await limit(env, `app-auth:${me.id}`, 20, 10);
    await purge();
    const code = randomHex(32);
    await run(env, "INSERT INTO app_codes (code_hash, kind, challenge, device, user_id, pass_check, expires_at) VALUES (?, 'code', ?, ?, ?, ?, ?)",
      await sha256(`code:${code}`), challenge, device, me.id, await passCheck(me), now + APP_CODE_MS);
    return { code };
  }

  if (method === 'POST' && arg === 'device' && sub === 'check') {
    needBrowser();
    const row = await findUserCode(env, (await readBody()).userCode, me, ip);
    return { device: row.device };
  }

  if (method === 'POST' && arg === 'device' && !sub) {
    const body = await readBody();
    const challenge = challengeInput(body.challenge);
    const device = deviceName(body.device);
    await limit(env, `app-device:${await sha256(ip)}`, 30, 10);
    await purge();
    const userCode = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => USER_CODE_CHARS[b % USER_CODE_CHARS.length]).join('');
    await run(env, "INSERT INTO app_codes (code_hash, kind, challenge, device, expires_at) VALUES (?, 'user', ?, ?, ?)",
      await userCodeHash(userCode), challenge, device, now + USER_CODE_MS);
    return { userCode, expiresIn: USER_CODE_MS / 1000 };
  }

  if (method === 'POST' && arg === 'token') return appToken(env, await readBody(), ip);

  if (arg === 'devices') {
    needUser();
    const id = Number(sub) || 0;
    const missing = () => fail(404, 'המכשיר לא נמצא');
    if (method === 'GET' && !sub) {
      const rows = await all(env, `SELECT id, name, device_id AS deviceId, version, platform, ip, created_at AS createdAt, last_seen AS lastSeen
        FROM app_devices WHERE user_id = ? AND last_seen > ? AND pass_check = ? ORDER BY last_seen DESC, id DESC`,
        me.id, now - APP_MS, await passCheck(me));
      return { devices: rows.map((d) => ({ ...d, current: d.id === me.app_id })) };
    }
    if (method === 'PUT' && sub) {
      const name = text(cleanName((await readBody()).name), 'שם המכשיר', 1, 60);
      const done = await run(env, 'UPDATE app_devices SET name = ? WHERE id = ? AND user_id = ?', name, id, me.id);
      return done.meta.changes ? { ok: true, name } : missing();
    }
    if (method === 'DELETE' && sub) {
      const done = await run(env, 'DELETE FROM app_devices WHERE id = ? AND user_id = ?', id, me.id);
      return done.meta.changes ? { ok: true } : missing();
    }
    if (method === 'DELETE') {
      // גם אישורים שעוד לא נאספו מתבטלים
      await run(env, 'DELETE FROM app_codes WHERE user_id = ?', me.id);
      await run(env, 'DELETE FROM app_devices WHERE user_id = ?', me.id);
      return { ok: true };
    }
  }

  return fail(404, 'לא נמצא');
}

/* ---------- אימות טלפון ---------- */

// הנרשם מתקשר למערכת, היא מזהה את המספר ומקריאה לו קוד, והוא מקליד את הקוד באתר.
// לא יוצאות שיחות מהמערכת, ולכן לא נצרכות יחידות.
const phoneRequired = (env) => !!(env.VERIFY_PHONE && env.YEMOT_SECRET);
const CODE_MS = 10 * 60 * 1000;
const CODE_ATTEMPTS = 5;

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '').replace(/^972/, '0');
  return /^0\d{8,9}$/.test(digits) ? digits : null;
}

// שומרים רק גיבוב של המספר, לא את המספר עצמו
const phoneHash = (env, phone) => sha256(`${env.YEMOT_SECRET}:${phone}`);
const phoneTaken = async (env, hash) => !!(await one(env, 'SELECT 1 AS x FROM user_phones WHERE phone_hash = ?', hash));

// מחזיר את גיבוב המספר אם הקוד נכון
async function checkPhoneCode(env, body) {
  const phone = normalizePhone(body.phone);
  if (!phone) fail(400, 'מספר הטלפון לא תקין');
  const hash = await phoneHash(env, phone);
  if (await phoneTaken(env, hash)) fail(409, 'המספר הזה כבר רשום בפורום');
  // כל ניסיון נספר לפני ההשוואה, כדי שאי אפשר יהיה לנחש את הקוד
  const counted = await run(env, 'UPDATE phone_codes SET attempts = attempts + 1 WHERE phone_hash = ? AND attempts < ? AND created_at > ?',
    hash, CODE_ATTEMPTS, Date.now() - CODE_MS);
  if (!counted.meta.changes) fail(400, 'אין קוד בתוקף למספר הזה. התקשרו שוב לקבלת קוד');
  const row = await one(env, 'SELECT code FROM phone_codes WHERE phone_hash = ?', hash);
  if (row.code !== String(body.code || '').trim()) fail(400, 'הקוד שגוי');
  return hash;
}

// הפנייה מגיעה משלוחת API בימות המשיח. התשובה היא פקודות טקסט למערכת הטלפונית.
async function yemotCall(env, request, url) {
  const params = new URLSearchParams(url.search);
  if (request.method === 'POST') for (const [k, v] of new URLSearchParams(await request.text())) params.append(k, v);
  const answer = (message) => new Response(message, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!phoneRequired(env) || params.get('key') !== env.YEMOT_SECRET) return new Response('forbidden', { status: 403 });
  if (params.get('hangup') === 'yes') return answer('ok');
  // בטקסט להקראה אסורים נקודה ומקף, כי הם מפרידים בין הודעות
  const say = (messages) => answer(`id_list_message=${messages}&go_to_folder=hangup`);
  const phone = normalizePhone(params.get('ApiPhone'));
  if (!phone) return say('t-לא זוהה מספר טלפון אנא התקשרו ממספר לא חסוי');
  const hash = await phoneHash(env, phone);
  if (await phoneTaken(env, hash)) return say('t-המספר הזה כבר רשום בפורום');
  try { await limit(env, `call:${hash}`, 10, 60); } catch { return say('t-יותר מדי ניסיונות אנא נסו מאוחר יותר'); }
  const code = String(1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000));
  await run(env, 'DELETE FROM phone_codes WHERE created_at < ?', Date.now() - CODE_MS);
  await run(env, 'INSERT OR REPLACE INTO phone_codes (phone_hash, code, attempts, created_at) VALUES (?, ?, 0, ?)', hash, code, Date.now());
  return say(`t-קוד האימות שלכם הוא.d-${code}.t-שוב.d-${code}.t-הקלידו אותו באתר`);
}

const TOPIC_COLUMNS = `t.id, t.type, t.title, t.tag, t.link, t.idea_id AS ideaId, t.pinned, t.locked, t.created_at AS createdAt, t.updated_at AS updatedAt,
  t.last_activity AS lastActivity, t.views, u.username AS author,
  (SELECT COUNT(*) FROM likes l WHERE l.topic_id = t.id) AS likes,
  (SELECT COUNT(*) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0) AS replies,
  (SELECT COUNT(*) FROM topics d WHERE d.idea_id = t.id AND d.deleted = 0) AS developments,
  EXISTS (SELECT 1 FROM likes l WHERE l.topic_id = t.id AND l.user_id = ?) AS liked,
  (SELECT COUNT(*) FROM dislikes d WHERE d.topic_id = t.id) AS dislikes,
  EXISTS (SELECT 1 FROM dislikes d WHERE d.topic_id = t.id AND d.user_id = ?) AS disliked,
  (SELECT COUNT(*) FROM needs n WHERE n.topic_id = t.id) AS needs,
  EXISTS (SELECT 1 FROM needs n WHERE n.topic_id = t.id AND n.user_id = ?) AS needed,
  (SELECT COUNT(*) FROM claims c WHERE c.topic_id = t.id) AS claims,
  EXISTS (SELECT 1 FROM claims c WHERE c.topic_id = t.id AND c.user_id = ?) AS claimed,
  EXISTS (SELECT 1 FROM topic_follows f WHERE f.topic_id = t.id AND f.user_id = ?) AS followed,
  EXISTS (SELECT 1 FROM saves s WHERE s.topic_id = t.id AND s.user_id = ?) AS saved,
  (SELECT r.id FROM replies r WHERE r.id = t.solved_reply AND r.topic_id = t.id AND r.deleted = 0) AS solvedReply`;
// מזהה המשתמש, פעם אחת לכל סימן שאלה שבעמודות
const COLUMN_USERS = TOPIC_COLUMNS.split('?').length - 1;
const columnArgs = (me) => Array(COLUMN_USERS).fill(me ? me.id : 0);
const LIST_COLUMNS = `${TOPIC_COLUMNS},
  (SELECT substr(r.body, 1, 120) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReply,
  (SELECT ru.username FROM replies r JOIN users ru ON ru.id = r.user_id WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReplyBy`;
// "חם": לייקים, "צריך" ותגובות, מחולקים בגיל הנושא בימים, כדי שחדשים יעלו
const hotOrder = (now) => `(2.0 + (SELECT COUNT(*) FROM likes l WHERE l.topic_id = t.id)
    + (SELECT COUNT(*) FROM needs n WHERE n.topic_id = t.id)
    + (SELECT COUNT(*) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0))
  / ((${Math.trunc(now)} - t.created_at) / 86400000.0 + 2) DESC`;
const WAITING_MS = 14 * 24 * 60 * 60 * 1000;
// lower של SQLite מקטין רק אותיות באנגלית
const lowerAscii = (value) => value.replace(/[A-Z]/g, (c) => c.toLowerCase());

async function listTopics(env, params, me) {
  const where = ['t.deleted = 0'];
  const args = columnArgs(me);
  // רשימות אישיות: רק למשתמש מחובר
  const personal = ['saved', 'followed', 'mine'].filter((name) => params.get(name) === '1');
  if (personal.length && !me) fail(401, 'צריך להתחבר');
  for (const name of personal) {
    where.push({
      saved: 'EXISTS (SELECT 1 FROM saves s WHERE s.topic_id = t.id AND s.user_id = ?)',
      followed: 'EXISTS (SELECT 1 FROM topic_follows f WHERE f.topic_id = t.id AND f.user_id = ?)',
      mine: 't.user_id = ?',
    }[name]);
    args.push(me.id);
  }
  if (params.get('waiting') === '1') {
    where.push(`t.type = 'idea' AND t.created_at < ?
      AND NOT EXISTS (SELECT 1 FROM topics d WHERE d.idea_id = t.id AND d.deleted = 0)
      AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.topic_id = t.id)`);
    args.push(Date.now() - WAITING_MS);
  }
  const type = params.get('type');
  if (type === 'idea' || type === 'dev') { where.push('t.type = ?'); args.push(type); }
  if (params.get('user')) { where.push('u.username = ?'); args.push(params.get('user')); }
  if (TAGS.includes(params.get('tag'))) { where.push('t.tag = ?'); args.push(params.get('tag')); }
  const search = (params.get('q') || '').trim().slice(0, 60);
  if (search) {
    // instr ולא LIKE: ב-D1 תבנית LIKE מוגבלת ל-50 בתים, וזה פחות מ-25 אותיות בעברית
    where.push(`(instr(lower(t.title), ?) > 0 OR instr(lower(t.body), ?) > 0
      OR EXISTS (SELECT 1 FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0 AND instr(lower(r.body), ?) > 0))`);
    const needle = lowerAscii(search);
    args.push(needle, needle, needle);
  }
  const developed = 'EXISTS (SELECT 1 FROM topics d WHERE d.idea_id = t.id AND d.deleted = 0)';
  const claimed = 'EXISTS (SELECT 1 FROM claims c WHERE c.topic_id = t.id)';
  const stage = { 1: `NOT ${developed}`, working: `NOT ${developed} AND ${claimed}`, done: developed }[params.get('open')];
  if (stage) where.push(stage);
  // הקטלוג צריך גם את תוכן הנושא, בשביל התמונה והתיאור
  const catalog = params.get('catalog') === '1' && type === 'dev';
  const order = { new: 't.created_at DESC', likes: 'likes DESC, t.created_at DESC', active: 't.last_activity DESC', hot: hotOrder(Date.now()) }[params.get('sort')]
    || 't.last_activity DESC';
  const page = Math.max(0, parseInt(params.get('page'), 10) || 0);
  // נושאים נעוצים בראש הרשימות, לא בחיפוש, לא בדף של משתמש ולא ברשימות אישיות
  const pinned = !search && !params.get('user') && !personal.length ? 't.pinned DESC, ' : '';
  const rows = await all(env, `SELECT ${LIST_COLUMNS}${catalog ? ', substr(t.body, 1, 2000) AS body' : ''}
    FROM topics t JOIN users u ON u.id = t.user_id WHERE ${where.join(' AND ')} ORDER BY ${pinned}${order}, t.id DESC LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE + 1, page * PAGE_SIZE);
  return { topics: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

async function findTopic(env, id) {
  return (await one(env, 'SELECT * FROM topics WHERE id = ? AND deleted = 0', id)) || fail(404, 'הנושא לא נמצא');
}

// צופה נחשב "כעת" אם הדף שלו דיווח בדקה האחרונה. רק משתמשים מחוברים נספרים
async function topicViewers(env, id, me) {
  const now = Date.now();
  const results = await env.DB.batch([
    ...(me ? [q(env, `INSERT OR REPLACE INTO viewers (topic_id, user_id, seen_at)
      SELECT id, ?, ? FROM topics WHERE id = ? AND deleted = 0`, me.id, now, id),
    q(env, 'DELETE FROM viewers WHERE topic_id = ? AND seen_at < ?', id, now - 60000)] : []),
    q(env, `SELECT u.username FROM viewers v JOIN users u ON u.id = v.user_id
      WHERE v.topic_id = ? AND v.seen_at >= ? ORDER BY u.username LIMIT 30`, id, now - 60000),
  ]);
  return { viewers: results[results.length - 1].results.map((r) => r.username) };
}

async function getTopic(env, id, me, countView) {
  // batch שולח את כל השאילתות למסד בפנייה אחת, והן רצות לפי הסדר
  const results = await env.DB.batch([
    ...(countView ? [q(env, 'UPDATE topics SET views = views + 1 WHERE id = ? AND deleted = 0', id)] : []),
    q(env, `SELECT ${TOPIC_COLUMNS}, t.body FROM topics t JOIN users u ON u.id = t.user_id
      WHERE t.id = ? AND t.deleted = 0`, ...columnArgs(me), id),
    q(env, `SELECT r.id, r.body, r.kind, r.created_at AS createdAt, u.username AS author,
        (SELECT COUNT(*) FROM reply_likes l WHERE l.reply_id = r.id) AS likes,
        EXISTS (SELECT 1 FROM reply_likes l WHERE l.reply_id = r.id AND l.user_id = ?) AS liked,
        (SELECT COUNT(*) FROM reply_dislikes d WHERE d.reply_id = r.id) AS dislikes,
        EXISTS (SELECT 1 FROM reply_dislikes d WHERE d.reply_id = r.id AND d.user_id = ?) AS disliked
      FROM replies r JOIN users u ON u.id = r.user_id WHERE r.topic_id = ? AND r.deleted = 0 ORDER BY r.id LIMIT 500`, me ? me.id : 0, me ? me.id : 0, id),
    q(env, `SELECT t.id, t.title, t.link, u.username AS author FROM topics t JOIN users u ON u.id = t.user_id
      WHERE t.idea_id = ? AND t.deleted = 0 ORDER BY t.id`, id),
    claimersQuery(env, id),
  ]);
  const [found, replies, developments, claimed] = results.slice(-4).map((r) => r.results);
  const topic = found[0];
  if (!topic) fail(404, 'הנושא לא נמצא');
  const idea = topic.ideaId
    ? await one(env, 'SELECT id, title FROM topics WHERE id = ? AND deleted = 0', topic.ideaId) : null;
  const claimers = claimed.map((r) => r.username);
  return { topic: { ...topic, claimers }, replies, developments, idea, claimers };
}

const claimersQuery = (env, id) => q(env, `SELECT u.username FROM claims c JOIN users u ON u.id = c.user_id
  WHERE c.topic_id = ? ORDER BY c.created_at, c.rowid`, id);

async function notify(env, userId, actorId, type, topicId) {
  if (userId === actorId) return;
  await run(env, 'INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at) VALUES (?, ?, ?, ?, ?)',
    userId, actorId, type, topicId, Date.now());
}

async function createTopic(env, body, me, origin) {
  const type = body.type === 'dev' ? 'dev' : 'idea';
  const title = text(body.title, 'כותרת', 4, 120);
  const content = text(body.body, 'תוכן', 10, 8000);
  const tag = TAGS.includes(body.tag) ? body.tag : 'אחר';
  await checkWords(env, title, content);
  let url = '';
  let idea = null;
  if (type === 'dev') {
    idea = await one(env, `SELECT id, user_id FROM topics WHERE id = ? AND type = 'idea' AND deleted = 0`, Number(body.ideaId) || 0);
    if (!idea) fail(400, 'צריך לתייג את הרעיון שפיתחת');
    url = link(body.link);
  }
  await limit(env, `topic:${me.id}`, 10, 60);
  const data = { type, title, content, tag, url, ideaId: idea ? idea.id : null };
  const reasons = await inspectPost(env, me, [title, content, url].join('\n'), origin);
  return reasons.length ? hold(env, 'topic', me, data, reasons) : publishTopic(env, data, me.id);
}

async function publishTopic(env, { type, title, content, tag, url, ideaId }, userId) {
  const idea = ideaId ? await one(env, `SELECT id, user_id FROM topics WHERE id = ? AND type = 'idea' AND deleted = 0`, ideaId) : null;
  if (type === 'dev' && !idea) fail(400, 'הרעיון שתויג כבר לא קיים');
  const now = Date.now();
  const result = await run(env, `INSERT INTO topics (type, title, body, tag, link, idea_id, user_id, created_at, updated_at, last_activity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, type, title, content, tag, url, idea ? idea.id : null, userId, now, now, now);
  const id = result.meta.last_row_id;
  if (idea) {
    await run(env, 'UPDATE topics SET last_activity = ? WHERE id = ?', now, idea.id);
    // מודיעים לבעל הרעיון ולכל מי שעשה לו לייק
    await run(env, `INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at)
      SELECT uid, ?, 'dev', ?, ? FROM (SELECT user_id AS uid FROM likes WHERE topic_id = ? UNION SELECT ?) WHERE uid <> ?`,
      userId, id, now, idea.id, idea.user_id, userId);
  }
  return { id };
}

async function toggleLike(env, id, me) {
  const topic = await findTopic(env, id);
  await limit(env, `like:${me.id}`, 120, 10);
  const removed = await run(env, 'DELETE FROM likes WHERE topic_id = ? AND user_id = ?', id, me.id);
  const liked = !removed.meta.changes;
  if (liked) {
    await run(env, 'INSERT OR IGNORE INTO likes (topic_id, user_id, created_at) VALUES (?, ?, ?)', id, me.id, Date.now());
    await run(env, 'DELETE FROM dislikes WHERE topic_id = ? AND user_id = ?', id, me.id);
  }
  await run(env, `DELETE FROM notifications WHERE type = 'like' AND actor_id = ? AND topic_id = ? AND is_read = 0`, me.id, id);
  if (liked) await notify(env, topic.user_id, me.id, 'like', id);
  const row = await one(env, 'SELECT COUNT(*) AS n FROM likes WHERE topic_id = ?', id);
  const down = await one(env, 'SELECT COUNT(*) AS n, COALESCE(MAX(user_id = ?), 0) AS mine FROM dislikes WHERE topic_id = ?', me.id, id);
  return { liked, likes: row.n, disliked: down.mine, dislikes: down.n };
}

// דיסלייק לנושא או לתגובה. לא שולח התראה ולא משפיע על המוניטין
async function toggleDislike(env, kind, id, me) {
  if (kind === 'topic') await findTopic(env, id);
  else if (!(await one(env, 'SELECT 1 AS x FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.id = ? AND r.deleted = 0 AND t.deleted = 0', id))) fail(404, 'התגובה לא נמצאה');
  await limit(env, `like:${me.id}`, 120, 10);
  const [down, up, key] = kind === 'topic' ? ['dislikes', 'likes', 'topic_id'] : ['reply_dislikes', 'reply_likes', 'reply_id'];
  const removed = await run(env, `DELETE FROM ${down} WHERE ${key} = ? AND user_id = ?`, id, me.id);
  const disliked = !removed.meta.changes;
  if (disliked) {
    await run(env, `INSERT OR IGNORE INTO ${down} (${key}, user_id, created_at) VALUES (?, ?, ?)`, id, me.id, Date.now());
    await run(env, `DELETE FROM ${up} WHERE ${key} = ? AND user_id = ?`, id, me.id);
    if (kind === 'topic') await run(env, `DELETE FROM notifications WHERE type = 'like' AND actor_id = ? AND topic_id = ? AND is_read = 0`, me.id, id);
  }
  const likes = await one(env, `SELECT COUNT(*) AS n, COALESCE(MAX(user_id = ?), 0) AS mine FROM ${up} WHERE ${key} = ?`, me.id, id);
  const dislikes = await one(env, `SELECT COUNT(*) AS n FROM ${down} WHERE ${key} = ?`, id);
  return { liked: likes.mine, likes: likes.n, disliked, dislikes: dislikes.n };
}

async function addReply(env, id, body, me, origin) {
  const content = text(body.body, 'תגובה', 1, 4000);
  const [topic] = await Promise.all([findTopic(env, id), checkWords(env, content)]);
  if (topic.locked && !isStaff(me)) fail(403, 'הנושא נעול לתגובות');
  const kind = body.kind === 'update' || body.kind === 'bug' ? body.kind : '';
  if (kind && topic.type !== 'dev') fail(400, 'אפשר לסמן כך רק בנושא של תוכנה');
  if (kind === 'update' && topic.user_id !== me.id) fail(403, 'עדכון גרסה מפרסם רק בעל התוכנה');
  await limit(env, `reply:${me.id}`, 30, 10);
  const reasons = await inspectPost(env, me, content, origin);
  return reasons.length ? hold(env, 'reply', me, { topicId: id, content, kind }, reasons) : publishReply(env, topic, content, me.id, kind);
}

async function publishReply(env, topic, content, userId, kind = '') {
  const id = topic.id;
  const now = Date.now();
  await env.DB.batch([
    q(env, 'INSERT INTO replies (topic_id, user_id, body, kind, created_at) VALUES (?, ?, ?, ?, ?)', id, userId, content, kind, now),
    q(env, 'UPDATE topics SET last_activity = ? WHERE id = ?', now, id),
    // בלי התראה למי שמגיב בנושא של עצמו
    ...(topic.user_id === userId ? [] : [q(env, "INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at) VALUES (?, ?, 'reply', ?, ?)",
      topic.user_id, userId, id, now)]),
    // עוקבי הנושא, בלי הכותב ובלי בעל הנושא שכבר קיבל
    q(env, `INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at)
      SELECT user_id, ?, 'reply', ?, ? FROM topic_follows WHERE topic_id = ? AND user_id <> ? AND user_id <> ?`,
    userId, id, now, id, userId, topic.user_id),
  ]);
  // תיוג @שם בתוך תגובה
  const names = [...new Set([...content.matchAll(/@([\p{L}\p{N}_-]{2,20})/gu)].map((m) => m[1]))].slice(0, 5);
  const mentioned = new Set();
  for (const name of names) {
    const user = await one(env, `SELECT id, EXISTS (SELECT 1 FROM topic_follows f WHERE f.topic_id = ? AND f.user_id = users.id) AS following
      FROM users WHERE username = ?`, id, name);
    // בעל הנושא ועוקביו כבר קיבלו התראה על התגובה
    if (!user || user.id === topic.user_id || user.following || mentioned.has(user.id)) continue;
    mentioned.add(user.id);
    await notify(env, user.id, userId, 'mention', id);
  }
  return { ok: true };
}

async function editTopic(env, topic, body, me, origin) {
  const title = text(body.title, 'כותרת', 4, 120);
  const content = text(body.body, 'תוכן', 10, 8000);
  await checkWords(env, title, content);
  const url = topic.type === 'dev' ? link(body.link) : '';
  await limit(env, `edit:${me.id}`, 30, 10);
  const data = { topicId: topic.id, title, content, tag: TAGS.includes(body.tag) ? body.tag : topic.tag, url };
  const reasons = await inspectPost(env, me, [title, content, url].join('\n'), origin);
  // עריכה חדשה מחליפה עריכה קודמת שעוד ממתינה
  await run(env, "DELETE FROM pending WHERE kind = 'edit' AND json_extract(data, '$.topicId') = ?", topic.id);
  if (reasons.length) return { ...await hold(env, 'edit', me, data, reasons), id: topic.id };
  return publishEdit(env, data);
}

async function publishEdit(env, { topicId, title, content, tag, url }) {
  await run(env, 'UPDATE topics SET title = ?, body = ?, tag = ?, link = ?, updated_at = ? WHERE id = ?',
    title, content, tag, url, Date.now(), topicId);
  return { id: topicId };
}

/* ---------- "צריך", "אני על זה", מעקב, שמירה ותשובה שעזרה ---------- */

// מוסיף את הסימון אם אין, ומסיר אם יש. מחזיר אם הוא קיים עכשיו
async function toggleMark(env, table, id, me, canAdd) {
  const removed = await run(env, `DELETE FROM ${table} WHERE topic_id = ? AND user_id = ?`, id, me.id);
  if (removed.meta.changes) return false;
  if (canAdd) canAdd();
  await run(env, `INSERT OR IGNORE INTO ${table} (topic_id, user_id, created_at) VALUES (?, ?, ?)`, id, me.id, Date.now());
  return true;
}

const countMarks = async (env, table, id) => (await one(env, `SELECT COUNT(*) AS n FROM ${table} WHERE topic_id = ?`, id)).n;

async function markTopic(env, id, action, me) {
  const topic = await findTopic(env, id);
  if ((action === 'need' || action === 'claim') && topic.type !== 'idea') fail(400, 'אפשר לסמן כך רק רעיונות');
  await limit(env, `mark:${me.id}`, 120, 10);
  if (action === 'follow') return { followed: await toggleMark(env, 'topic_follows', id, me) };
  if (action === 'save') return { saved: await toggleMark(env, 'saves', id, me) };
  if (action === 'need') {
    const needed = await toggleMark(env, 'needs', id, me);
    return { needed, needs: await countMarks(env, 'needs', id) };
  }
  // בנושא נעול אי אפשר להצטרף, אבל אפשר להסיר את הסימון
  const claimed = await toggleMark(env, 'claims', id, me, () => { if (topic.locked) fail(403, 'הנושא נעול'); });
  await run(env, "DELETE FROM notifications WHERE type = 'claim' AND actor_id = ? AND topic_id = ? AND is_read = 0", me.id, id);
  if (claimed) await notify(env, topic.user_id, me.id, 'claim', id);
  const claimers = (await claimersQuery(env, id).all()).results.map((r) => r.username);
  return { claimed, claims: claimers.length, claimers };
}

// התגובה שעזרה. רק כותב הנושא או הצוות
async function solveTopic(env, id, body, me) {
  const topic = await findTopic(env, id);
  if (topic.user_id !== me.id && !isStaff(me)) fail(403, 'רק מי שפתח את הנושא או הצוות יכולים לסמן תשובה');
  const replyId = body.replyId == null ? null : Number(body.replyId) || 0;
  const reply = replyId === null ? null
    : (await one(env, 'SELECT id, user_id FROM replies WHERE id = ? AND topic_id = ? AND deleted = 0', replyId, id)) || fail(404, 'התגובה לא נמצאה');
  if (topic.solved_reply === replyId) return { solvedReply: replyId };
  await limit(env, `mark:${me.id}`, 120, 10);
  await run(env, 'UPDATE topics SET solved_reply = ? WHERE id = ?', replyId, id);
  await run(env, "DELETE FROM notifications WHERE type = 'solved' AND topic_id = ? AND is_read = 0", id);
  if (reply) await notify(env, reply.user_id, me.id, 'solved', id);
  return { solvedReply: replyId };
}

// תקלה שדווחה: בעל התוכנה או הצוות מסמנים שתוקנה, או מבטלים
async function toggleFixed(env, id, me) {
  const reply = (await one(env, `SELECT r.kind, t.user_id AS owner FROM replies r JOIN topics t ON t.id = r.topic_id
    WHERE r.id = ? AND r.deleted = 0 AND t.deleted = 0`, id)) || fail(404, 'התגובה לא נמצאה');
  if (reply.kind !== 'bug' && reply.kind !== 'fixed') fail(400, 'זו לא תגובה של דיווח תקלה');
  if (reply.owner !== me.id && !isStaff(me)) fail(403, 'רק בעל התוכנה או הצוות יכולים לסמן');
  await limit(env, `mark:${me.id}`, 120, 10);
  const kind = reply.kind === 'bug' ? 'fixed' : 'bug';
  await run(env, 'UPDATE replies SET kind = ? WHERE id = ?', kind, id);
  return { kind };
}

/* ---------- עמוד הבית: רעיון השבוע, נושאים דומים, אקראי ומובילים ---------- */

async function highlights(env, me) {
  const [weekIdea, stats] = await Promise.all([
    // הרעיון שקיבל הכי הרבה לייקים בשבוע האחרון
    one(env, `SELECT ${LIST_COLUMNS} FROM topics t JOIN users u ON u.id = t.user_id
      JOIN (SELECT topic_id, COUNT(*) AS n FROM likes WHERE created_at > ? GROUP BY topic_id) w ON w.topic_id = t.id
      WHERE t.deleted = 0 AND t.type = 'idea' ORDER BY w.n DESC, t.created_at DESC, t.id DESC LIMIT 1`,
    ...columnArgs(me), Date.now() - 7 * DAY_MS),
    one(env, `SELECT
      (SELECT COUNT(*) FROM topics WHERE type = 'idea' AND deleted = 0) AS ideas,
      (SELECT COUNT(*) FROM topics WHERE type = 'dev' AND deleted = 0) AS developments,
      (SELECT COUNT(*) FROM users WHERE blocked = 0 OR (blocked_until > 0 AND blocked_until <= ?)) AS members`, Date.now()),
  ]);
  return { weekIdea: weekIdea || null, stats };
}

// מילים נפוצות שלא מעידות על דמיון בין רעיונות
const COMMON_WORDS = new Set(['אתר', 'אתרים', 'אפליקציה', 'אפליקציית', 'תוכנה', 'תוכנת', 'תוסף', 'רעיון', 'כלי', 'מערכת', 'של', 'את', 'על', 'עם', 'או', 'גם', 'כל',
  'לא', 'אם', 'כדי', 'בשביל', 'עבור', 'לכל', 'שיהיה', 'יהיה', 'זה', 'יש', 'אין', 'איך', 'מה', 'למחשב', 'מחשב']);

async function similarIdeas(env, title) {
  const words = [...new Set(bare(title.slice(0, 120)).split(/[^\p{L}\p{N}"'׳״]+/u)
    .map((word) => word.replace(/^["'׳״]+|["'׳״]+$/g, ''))
    .filter((word) => word.length >= 2 && !COMMON_WORDS.has(word))
    // בלי אות השימוש בתחילת מילה ארוכה: "ולניהול" ימצא גם "לניהול"
    .map((word) => (word.length >= 5 && /^[והבלש]/.test(word) ? word.slice(1) : word))
    .filter((word) => !COMMON_WORDS.has(word)))].slice(0, 6);
  if (!words.length) return { topics: [] };
  // מילה בכותרת שווה 3 נקודות ובתוכן נקודה אחת
  const score = words.map(() => '3 * (instr(lower(t.title), ?) > 0) + (instr(lower(t.body), ?) > 0)').join(' + ');
  const rows = await all(env, `SELECT id, title, likes FROM (
      SELECT t.id, t.title, (SELECT COUNT(*) FROM likes l WHERE l.topic_id = t.id) AS likes, ${score} AS score
      FROM topics t WHERE t.type = 'idea' AND t.deleted = 0)
    WHERE score >= 2 ORDER BY score DESC, likes DESC, id DESC LIMIT 5`, ...words.flatMap((word) => [word, word]));
  return { topics: rows };
}

const randomIdea = async (env) =>
  (await one(env, "SELECT id, title FROM topics WHERE type = 'idea' AND deleted = 0 ORDER BY RANDOM() LIMIT 1")) || { id: null };

// המובילים ב-30 הימים האחרונים. לייקים: מאחרים, על נושאים ועל תגובות
const leaders = async (env) => ({
  leaders: await all(env, `SELECT u.username, SUM(x.ideas) AS ideas, SUM(x.developments) AS developments, SUM(x.likes) AS likes,
      SUM(x.developments) * 5 + SUM(x.ideas) * 2 + SUM(x.likes) AS points
    FROM (
      SELECT user_id, SUM(type = 'idea') AS ideas, SUM(type = 'dev') AS developments, 0 AS likes
        FROM topics WHERE deleted = 0 AND created_at > ?1 GROUP BY user_id
      UNION ALL SELECT t.user_id, 0, 0, COUNT(*) FROM likes l JOIN topics t ON t.id = l.topic_id
        WHERE l.created_at > ?1 AND t.deleted = 0 AND l.user_id <> t.user_id GROUP BY t.user_id
      UNION ALL SELECT r.user_id, 0, 0, COUNT(*) FROM reply_likes l JOIN replies r ON r.id = l.reply_id JOIN topics t ON t.id = r.topic_id
        WHERE l.created_at > ?1 AND r.deleted = 0 AND t.deleted = 0 AND l.user_id <> r.user_id GROUP BY r.user_id
    ) x JOIN users u ON u.id = x.user_id
    WHERE u.blocked = 0 OR (u.blocked_until > 0 AND u.blocked_until <= ?2)
    GROUP BY u.id ORDER BY points DESC, developments DESC, u.id LIMIT 20`, Date.now() - 30 * DAY_MS, Date.now()),
});

async function userBadges(env, u) {
  const row = await one(env, `SELECT
    (SELECT COUNT(*) FROM topics WHERE user_id = ?1 AND deleted = 0 AND type = 'idea') AS ideas,
    (SELECT COUNT(*) FROM topics WHERE user_id = ?1 AND deleted = 0 AND type = 'dev') AS developments,
    (SELECT COUNT(*) FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.user_id = ?1 AND r.deleted = 0 AND t.deleted = 0) AS replies,
    EXISTS (SELECT 1 FROM topics i JOIN topics d ON d.idea_id = i.id AND d.deleted = 0
      WHERE i.user_id = ?1 AND i.deleted = 0 AND i.type = 'idea') AS opened`, u.id);
  return [
    row.ideas >= 3 && 'ממציא',
    row.developments >= 1 && 'מגשים',
    row.replies >= 10 && 'בודק זהב',
    row.opened && 'ממציא ראשון',
    Date.now() - u.created_at >= 365 * DAY_MS && 'שנה בבית היוצר',
  ].filter(Boolean);
}

const findUser = async (env, name) =>
  (await one(env, 'SELECT * FROM users WHERE username = ?', name || '')) || fail(404, 'המשתמש לא נמצא');

/* ---------- ניהול ---------- */

const REPORT_REASONS = ['ספאם או פרסומת', 'תוכן לא ראוי', 'פגיעה באדם', 'פרטים אישיים', 'תוכנה או קישור מזיקים', 'קישור שבור', 'אחר'];
const BLOCK_DAYS = [0, 1, 3, 7, 30]; // 0 = ללא הגבלת זמן
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RULES = [
  'כותבים בשפה נקייה ומכבדת. אסורים ניבול פה, חוצפה ועלבונות.',
  'לשון הרע ורכילות אסורות בהחלט, גם ברמז ובבדיחה, על אדם, קהילה, עסק או תוכנה של אחר, וגם בהודעה פרטית.',
  'אין ללבות מחלוקות ושנאה, ואין להתווכח על השקפות.',
  'אין לבקר רבנים וגדולי ישראל או לזלזל בהם.',
  'השיח ענייני, בלי קלות ראש.',
  'אין להעלות תמונות של נשים או תמונות שאינן צנועות.',
  'אין לפרסם דרכים לעקוף סינון.',
  'אין לדבר על כלים של בינה מלאכותית (AI).',
  'אין להעלות רעיונות או תוכנות לבידור: משחקים, סרטים, ספורט וכדומה.',
  'אין לפרסם דברים שנוגדים את דעת גדולי ישראל או שאינם מקובלים בציבור החרדי, כולל קידום אקדמיה, גיוס, שירות לאומי, ידוענים וזמרים.',
  'רעיון אחד בכל נושא, ומחפשים קודם אם הוא כבר קיים.',
  'מפרסמים רק תוכנה שפיתחתם או שיש לכם רשות לפרסם, ולא תוכנה מזיקה.',
  'לא מפרסמים פרטים אישיים.',
  'טקסט ותמונות נבדקים אוטומטית. מה שנחשד ממתין לאישור מנהל.',
  'בשבוע הראשון אחרי ההרשמה, כל הודעה פרטית נשלחת רק אחרי אישור מנהל.',
  'הודעות פרטיות אינן סודיות: המנהל יכול לקרוא אותן בכל עת.',
  'אפשר לדווח על כל תוכן. מי שמפר את התקנון ייחסם.',
];

async function getSetting(env, key, fallback) {
  const row = await one(env, 'SELECT v FROM settings WHERE k = ?', key);
  if (!row) return fallback;
  try { return JSON.parse(row.v); } catch { return fallback; }
}
const setSetting = (env, key, value) => run(env, 'INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)', key, JSON.stringify(value));

// לפני ההשוואה מסירים ניקוד, תווים בלתי נראים וסימני עיצוב
const bare = (value) => String(value).normalize('NFKC').toLowerCase()
  .replace(/\u05BE/g, ' ').replace(/[\u0591-\u05C7\u200B-\u200F\u2060\uFEFF*~`|]/g, '');

// המילה האסורה הראשונה שמופיעה בטקסט כמילה שלמה (גם עם אותיות כמו ו, ה, ב לפניה)
async function bannedWord(env, value) {
  const words = await getSetting(env, 'words', []);
  const content = bare(value);
  return words.find((word) => {
    const pattern = bare(word).trim().split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    return pattern && new RegExp(`(?<![\\p{L}\\p{N}])[ובהלמשכ]{0,3}${pattern}(?![\\p{L}\\p{N}])`, 'u').test(content);
  });
}
async function checkWords(env, ...values) {
  const word = await bannedWord(env, values.join('\n'));
  if (word) fail(400, `יש בטקסט מילה שאסורה בפורום: "${word}"`);
}

/* ---------- בדיקה אוטומטית ותור אישור ---------- */

// מודל ההחלטות של Cloudflare נותן לכל שאלה ציון בין 0 ל-1. מהסף ומעלה התוכן ממתין למנהל.
const MODERATION_MODEL = '@cf/cloudflare/clef-flash';
const THRESHOLD = 0.35;
const CHUNK = 1500;
const MAX_WAITING = 20;
const NEW_MEMBER_MS = 7 * DAY_MS;
const CHECK_FAILED = 'הבדיקה האוטומטית לא פעלה';
// לכל בדיקה: הסיבה שמוצגת למנהל, והשאלה למודל
const TEXT_CHECKS = {
  profanity: ['ניבול פה', 'Does this Hebrew forum message contain profanity, vulgar or obscene language?'],
  rude: ['חוצפה או זלזול', 'Is the writer rude, aggressive, mocking, dismissive or impudent (chutzpah) toward the reader or anyone, for example telling someone to shut up or asking who they are to speak?'],
  gossip: ['חשש לשון הרע', 'Does this Hebrew message say something negative about a specific identifiable person, business, community or their product (lashon hara or gossip)?'],
  dispute: ['מחלוקת או פגיעה ברבנים', 'Does this Hebrew message criticise rabbis or Torah leaders, or stir up disputes between religious communities or outlooks?'],
  bypass: ['עקיפת סינון', 'Does this Hebrew message ask or explain how to bypass, disable or get around an internet content filter?'],
  aitools: ['שיחה על כלי AI', 'Does this Hebrew message talk about, recommend or ask about artificial intelligence (AI) tools, for example chatbots, ChatGPT, Claude, Gemini, AI image generators or AI coding assistants?'],
  entertainment: ['בידור ופנאי', 'Is this message about games, sports, films, television, singers, celebrities or other leisure entertainment?'],
  modesty: ['צניעות והשקפה', 'Does this message involve romance, dating, immodesty, or talk between men and women that is not practical, or promote academic studies, army enlistment or national service?'],
};
const IMAGE_CHECKS = {
  female: ['אישה או ילדה בתמונה', 'Does the image show a woman or a girl in any form (photo, drawing, cartoon, icon or statue), even partly, such as hair, face, hands or body?'],
  immodest: ['חוסר צניעות', 'Does the image show immodest clothing, exposed skin such as bare shoulders, chest, stomach or thighs, or romantic physical contact?'],
  improper: ['תוכן לא ראוי', 'Is the image unsuitable for a strict religious forum for another reason: violence, gore, weapons pointed at people, idols or symbols of other religions, rude gestures, or film, game or celebrity entertainment content?'],
};

// מחזיר את הסיבות לעצירה. רשימה ריקה = עבר. כשהבדיקה עצמה נכשלת, התוכן לא עובר
async function inspect(env, checks, state, image) {
  try {
    const questions = Object.fromEntries(Object.entries(checks).map(([id, [, instructions]]) => [id, { type: 'noul', instructions }]));
    const result = await env.AI.run(MODERATION_MODEL, { model: 'clef-flash', state, questions, ...(image ? { images: [image] } : {}) });
    return Object.entries(checks).filter(([id]) => {
      const score = result.answers[id].noul;
      if (typeof score !== 'number') throw new Error('no score');
      return score >= THRESHOLD;
    }).map(([, [label]]) => label);
  } catch (error) {
    console.error('moderation failed', String(error));
    return [CHECK_FAILED];
  }
}

// טקסט ארוך נבדק בחלקים, כדי שמשפט אחד לא ייבלע בתוך הרבה טקסט תקין
async function inspectText(env, content) {
  const parts = [];
  let current = '';
  for (const line of content.split('\n').flatMap((l) => l.match(/.{1,1500}/gs) || [])) {
    if (current && current.length + line.length > CHUNK) { parts.push(current); current = ''; }
    current += `${line}\n`;
  }
  if (current.trim()) parts.push(current);
  const results = await Promise.all(parts.map((part) => inspect(env, TEXT_CHECKS, part)));
  return [...new Set(results.flat())];
}

/* ---------- אישור קישורים (נטפרי) ---------- */

const LINK_REASON = 'יש בהודעה קישור';
const DEFAULT_SITE = 'https://better-world-il.github.io/tzmicha/';
// בלי סיומות שהן בעיקר שמות קבצים או קוד (js, py, md, sh, zip, name, id)
const TLDS = ['com', 'net', 'org', 'edu', 'gov', 'il', 'co', 'io', 'me', 'ly', 'app', 'dev', 'info', 'biz', 'xyz', 'online', 'site', 'store', 'tech', 'ai',
  'gl', 'gg', 'to', 'cc', 'tv', 'us', 'uk', 'de', 'fr', 'ru', 'cn', 'in', 'ca', 'au', 'eu', 'nl', 'es', 'it', 'ch', 'pl', 'br', 'jp', 'tk', 'ml', 'ga', 'cf', 'gq',
  'club', 'shop', 'live', 'pro', 'cloud', 'space', 'website', 'fun', 'icu', 'blog', 'art', 'win', 'vip', 'mobi', 'asia', 'fm', 'im', 'ws', 'vc', 'buzz',
  'link', 'digital', 'email', 'network', 'software', 'download', 'media', 'world', 'today', 'tools', 'zone', 'news'];
// דומיין בלי http, למשל drive.google.com/file. לא מתחילים באמצע מילה
const DOMAIN = new RegExp(`(?<![a-z0-9_-])(?<![a-z0-9_-]\\.)(?:[a-z0-9_-]+\\.)+(?:${TLDS.join('|')})(?![a-z0-9_-])(?:[/?#:][^\\s)]*)?`, 'gi');
const DOTNET = /^(?:asp|vb|ado|ml)\.net$/i;

// קישור לפורום עצמו, או תמונה שהועלתה אליו
function ownLink(address, origin, site) {
  // בלי סימני פיסוק ועיצוב שנדבקו בסוף
  const clean = address.replace(/[\]\[.,;:!?'"<>*~|`}{]+$/, '');
  // תווים כמו @ או גרשיים יכולים להסתיר כתובת אחרת, ולכן קישור כזה לא נחשב של הפורום
  if (!/^[\p{L}\p{M}\p{N}_.~:/?#%=&+-]+$/u.test(clean) || clean.indexOf('://', 8) >= 0) return false;
  let url;
  try { url = new URL(clean); } catch { return false; }
  if (url.origin === origin && url.pathname.startsWith('/api/img/')) return IMAGE_NAME.test(url.pathname.slice('/api/img/'.length));
  const home = new URL(site);
  return url.host === home.host && `${url.pathname}/`.startsWith(home.pathname.replace(/\/*$/, '/'));
}

// יש בטקסט קישור לאתר אחר. origin היא כתובת השרת (לתמונות)
function hasLink(env, content, origin) {
  const site = env.SITE_URL || DEFAULT_SITE;
  const rest = String(content).normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/https?:\/\/[^\s)]+/gi, (address) => (ownLink(address, origin, site) ? ' ' : address));
  if (/[a-z]:\/\/[^\s/]/i.test(rest) || /(?<![a-z0-9])www\.[a-z0-9]/i.test(rest)) return true;
  // כתובת IP עם נתיב או פורט, ודומיין בעברית
  if (/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}[/:][a-z0-9]/i.test(rest) || /[\p{L}\p{N}-]\.קום(?!\p{L})/u.test(rest)) return true;
  return [...rest.matchAll(DOMAIN)].some((match) => {
    const found = match[0].replace(/^[-_]+/, '');
    return !DOTNET.test(found) && !ownLink(`https://${found}`, origin, site);
  });
}

// הבדיקה האוטומטית, ואצל מי שאינו בצוות גם קישורים
async function inspectPost(env, me, content, origin) {
  const reasons = await inspectText(env, content);
  if (!isStaff(me) && hasLink(env, content, origin)) reasons.push(LINK_REASON);
  return reasons;
}

async function hold(env, kind, me, data, reasons) {
  const waiting = await one(env, 'SELECT COUNT(*) AS n FROM pending WHERE user_id = ?', me.id);
  if (waiting.n >= MAX_WAITING) fail(429, 'יש לך הרבה הודעות שממתינות לאישור. אפשר לשלוח שוב אחרי שהמנהל יטפל בהן');
  await run(env, 'INSERT INTO pending (kind, user_id, data, reason, created_at) VALUES (?, ?, ?, ?, ?)',
    kind, me.id, JSON.stringify(data), reasons.join(', '), Date.now());
  return { pending: true };
}

// הודעות פרטיות ממתינות גלויות רק למנהל
const pendingFilter = (me) => (me.is_admin ? '' : "WHERE kind <> 'message'");
const pendingCount = async (env, me) => (await one(env, `SELECT COUNT(*) AS n FROM pending ${pendingFilter(me)}`)).n;

async function listPending(env, me) {
  const rows = await all(env, `SELECT p.id, p.kind, p.data, p.reason, p.created_at AS createdAt, u.username AS author
    FROM (SELECT * FROM pending ${pendingFilter(me)}) p JOIN users u ON u.id = p.user_id ORDER BY p.id LIMIT 100`);
  const items = [];
  for (const { data: raw, ...row } of rows) {
    const data = JSON.parse(raw);
    const item = { ...row, title: data.title, body: data.content, link: data.url, topicId: data.topicId };
    if (data.toId) item.to = (await one(env, 'SELECT username FROM users WHERE id = ?', data.toId))?.username;
    if (data.topicId) item.topicTitle = (await one(env, 'SELECT title FROM topics WHERE id = ?', data.topicId))?.title;
    items.push(item);
  }
  return { items };
}

async function pendingImage(env, id) {
  const row = await one(env, "SELECT data FROM pending WHERE id = ? AND kind = 'image'", id);
  const name = row && JSON.parse(row.data).name;
  const image = name && await one(env, 'SELECT data FROM uploads WHERE name = ?', name);
  if (!image) fail(404, 'התמונה לא נמצאה');
  return { src: `data:${IMAGE_TYPES[name.split('.')[1]]};base64,${image.data}` };
}

async function handlePending(env, body, me) {
  if (body.action !== 'approve' && body.action !== 'reject') fail(400, 'פעולה לא מוכרת');
  const row = (await one(env, 'SELECT * FROM pending WHERE id = ?', Number(body.id) || 0)) || fail(404, 'הפריט כבר טופל');
  if (row.kind === 'message' && !me.is_admin) fail(403, 'רק מנהל יכול לאשר הודעות פרטיות');
  const data = JSON.parse(row.data);
  if (body.action === 'approve') {
    let topicId = data.topicId;
    if (row.kind === 'topic') topicId = (await publishTopic(env, data, row.user_id)).id;
    if (row.kind === 'reply') await publishReply(env, await findTopic(env, topicId), data.content, row.user_id, data.kind);
    if (row.kind === 'edit') { await findTopic(env, topicId); await publishEdit(env, data); }
    if (row.kind === 'message') {
      await run(env, 'INSERT INTO messages (from_id, to_id, body, created_at) VALUES (?, ?, ?, ?)', row.user_id, data.toId, data.content, Date.now());
    }
    if (row.kind === 'image') await run(env, 'UPDATE uploads SET held = 0 WHERE name = ?', data.name);
    if (topicId) await notify(env, row.user_id, me.id, 'approved', topicId);
  } else if (row.kind === 'image') {
    await run(env, 'DELETE FROM uploads WHERE name = ?', data.name);
  }
  await run(env, 'DELETE FROM pending WHERE id = ?', row.id);
  return { ok: true };
}

// צפייה של מנהל בהודעות פרטיות
async function adminMessages(env, url) {
  const a = url.searchParams.get('a');
  const b = url.searchParams.get('b');
  const since = await getSetting(env, 'pm_since', 0);
  if (!a || !b) {
    return { chats: await all(env, `SELECT a.username AS a, b.username AS b, COUNT(*) AS n, MAX(m.created_at) AS createdAt
      FROM messages m JOIN users a ON a.id = MIN(m.from_id, m.to_id) JOIN users b ON b.id = MAX(m.from_id, m.to_id)
      WHERE m.created_at >= ? GROUP BY a.id, b.id ORDER BY createdAt DESC LIMIT 200`, since) };
  }
  const first = (await findUser(env, a)).id;
  const two = (await findUser(env, b)).id;
  const rows = await all(env, `SELECT u.username AS author, m.body, m.created_at AS createdAt FROM messages m JOIN users u ON u.id = m.from_id
    WHERE ((m.from_id = ? AND m.to_id = ?) OR (m.from_id = ? AND m.to_id = ?)) AND m.created_at >= ?
    ORDER BY m.id DESC LIMIT 200`, first, two, two, first, since);
  return { messages: rows.reverse() };
}

// לא על עצמך, לא על מנהל, ומנחה רק על משתמש רגיל
function needAuthority(me, target) {
  if (target.id === me.id) fail(400, 'אי אפשר לבצע את הפעולה על עצמך');
  if (target.is_admin) fail(400, 'אי אפשר לבצע את הפעולה על מנהל. קודם מסירים ממנו את התפקיד');
  if (target.is_mod && !me.is_admin) fail(403, 'רק מנהל יכול לפעול נגד מנחה');
}

const closeReports = (env, me, where, ...args) => run(env,
  `UPDATE reports SET status = 'closed', handled_by = ?, handled_at = ? WHERE status = 'open' AND ${where}`, me.id, Date.now(), ...args);

// מחיקת נושא מעבירה אותו לסל המיחזור. כשהכותב מוחק בעצמו, הדיווח נשאר לטיפול הצוות.
async function removeTopic(env, id, me) {
  await run(env, 'UPDATE topics SET deleted = 1, deleted_at = ?, deleted_by = ?, pinned = 0 WHERE id = ?', Date.now(), me.id, id);
  await run(env, 'DELETE FROM notifications WHERE topic_id = ?', id);
  if (isStaff(me)) await closeReports(env, me, 'topic_id = ?', id);
}
async function removeReply(env, id, me) {
  await run(env, 'UPDATE replies SET deleted = 1 WHERE id = ?', id);
  if (isStaff(me)) await closeReports(env, me, "kind = 'reply' AND target_id = ?", id);
}

const reportKind = (value) => (value === 'reply' || value === 'message' ? value : 'topic');

async function addReport(env, body, me) {
  const kind = reportKind(body.kind);
  // על הודעה פרטית מדווח רק מי שקיבל אותה
  const target = kind === 'message'
    ? await one(env, 'SELECT id, from_id AS user_id, 0 AS topic_id FROM messages WHERE id = ? AND to_id = ?', Number(body.id) || 0, me.id)
    : kind === 'reply'
    ? await one(env, `SELECT r.id, r.user_id, r.topic_id FROM replies r JOIN topics t ON t.id = r.topic_id
        WHERE r.id = ? AND r.deleted = 0 AND t.deleted = 0`, Number(body.id) || 0)
    : await one(env, 'SELECT id, user_id, id AS topic_id FROM topics WHERE id = ? AND deleted = 0', Number(body.id) || 0);
  if (!target) fail(404, 'התוכן לא נמצא');
  if (target.user_id === me.id) fail(400, 'אי אפשר לדווח על תוכן שלך');
  if (!REPORT_REASONS.includes(body.reason)) fail(400, 'צריך לבחור סיבה');
  const open = await one(env, "SELECT 1 AS x FROM reports WHERE reporter_id = ? AND kind = ? AND target_id = ? AND status = 'open'",
    me.id, kind, target.id);
  if (open) return { ok: true };
  await limit(env, `report:${me.id}`, 10, 60);
  await run(env, 'INSERT INTO reports (reporter_id, kind, target_id, topic_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    me.id, kind, target.id, target.topic_id, body.reason, String(body.details || '').trim().slice(0, 500), Date.now());
  return { ok: true };
}

const openReportCount = async (env, me) =>
  (await one(env, `SELECT COUNT(*) AS n FROM (SELECT DISTINCT kind, target_id FROM reports
    WHERE status = 'open' ${me.is_admin ? '' : "AND kind <> 'message'"})`)).n;

async function adminStats(env, url, me) {
  // הפרש השעות של הדפדפן בדקות, כדי שהימים בגרף יהיו לפי השעון המקומי
  const offset = Math.max(-840, Math.min(840, parseInt(url.searchParams.get('tz'), 10) || 0)) * 60;
  const now = Date.now();
  const unanswered = 't.deleted = 0 AND NOT EXISTS (SELECT 1 FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0)';
  const counts = await one(env, `SELECT
    (SELECT COUNT(*) FROM users) AS users,
    (SELECT COUNT(*) FROM users WHERE created_at > ?) AS usersWeek,
    (SELECT COUNT(*) FROM topics WHERE deleted = 0) AS topics,
    (SELECT COUNT(*) FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.deleted = 0 AND t.deleted = 0) AS replies,
    (SELECT COUNT(*) FROM topics t WHERE ${unanswered}) AS unanswered,
    (SELECT COUNT(*) FROM users WHERE blocked = 1 AND (blocked_until = 0 OR blocked_until > ?)) AS blocked,
    (SELECT COUNT(*) FROM topics WHERE deleted = 1) AS trash`, now - 7 * DAY_MS, now);
  const daily = (table, filter) => all(env, `SELECT date(created_at / 1000 + ?, 'unixepoch') AS day, COUNT(*) AS n
    FROM ${table} WHERE created_at > ? ${filter} GROUP BY day`, offset, now - 15 * DAY_MS);
  return {
    counts: { ...counts, reports: await openReportCount(env, me) },
    daily: { users: await daily('users', ''), topics: await daily('topics', 'AND deleted = 0'), replies: await daily('replies', 'AND deleted = 0') },
    newUsers: await all(env, 'SELECT username, created_at AS createdAt FROM users ORDER BY id DESC LIMIT 8'),
    waiting: await all(env, `SELECT t.id, t.title, t.created_at AS createdAt FROM topics t WHERE ${unanswered} ORDER BY t.id DESC LIMIT 8`),
  };
}

async function adminUsers(env, url) {
  const search = (url.searchParams.get('q') || '').trim().slice(0, 20).replace(/[!%_]/g, '!$&');
  const page = Math.max(0, parseInt(url.searchParams.get('page'), 10) || 0);
  const rows = await all(env, `SELECT u.username, u.created_at AS createdAt, u.is_admin, u.is_mod, u.blocked, u.blocked_until, u.block_reason,
      (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0) AS topics,
      (SELECT COUNT(*) FROM replies r WHERE r.user_id = u.id AND r.deleted = 0) AS replies,
      (SELECT COUNT(*) FROM warnings w WHERE w.user_id = u.id) AS warnings
    FROM users u WHERE u.username LIKE ? ESCAPE '!' ORDER BY u.id DESC LIMIT 51 OFFSET ?`, `%${search}%`, page * 50);
  return {
    users: rows.slice(0, 50).map((u) => ({
      username: u.username, createdAt: u.createdAt, isAdmin: !!u.is_admin, isMod: !!u.is_mod, blocked: isBlocked(u),
      blockedUntil: u.blocked_until, blockReason: u.block_reason, topics: u.topics, replies: u.replies, warnings: u.warnings,
    })),
    more: rows.length > 50,
  };
}

const listReports = async (env, me) => ({
  reports: [...await all(env, `SELECT r.kind, r.target_id AS targetId, r.topic_id AS topicId, r.reason, r.details, r.created_at AS createdAt,
      u.username AS reporter, t.title,
      CASE r.kind WHEN 'topic' THEN substr(t.body, 1, 400) ELSE substr(rp.body, 1, 400) END AS excerpt,
      CASE r.kind WHEN 'topic' THEN ta.username ELSE ra.username END AS author,
      CASE r.kind WHEN 'topic' THEN t.deleted ELSE (rp.deleted OR t.deleted) END AS deleted
    FROM reports r JOIN users u ON u.id = r.reporter_id JOIN topics t ON t.id = r.topic_id JOIN users ta ON ta.id = t.user_id
      LEFT JOIN replies rp ON r.kind = 'reply' AND rp.id = r.target_id LEFT JOIN users ra ON ra.id = rp.user_id
    WHERE r.status = 'open' ORDER BY r.id LIMIT 300`),
  ...(me.is_admin ? await all(env, `SELECT r.kind, r.target_id AS targetId, 0 AS topicId, r.reason, r.details, r.created_at AS createdAt,
      u.username AS reporter, '' AS title, substr(m.body, 1, 400) AS excerpt, a.username AS author, m.id IS NULL AS deleted
    FROM reports r JOIN users u ON u.id = r.reporter_id LEFT JOIN messages m ON m.id = r.target_id LEFT JOIN users a ON a.id = m.from_id
    WHERE r.status = 'open' AND r.kind = 'message' ORDER BY r.id LIMIT 100`) : [])],
});

async function handleReport(env, body, me) {
  const kind = reportKind(body.kind);
  if (kind === 'message' && !me.is_admin) fail(403, 'רק מנהל יכול לטפל בדיווח על הודעה פרטית');
  const id = Number(body.id) || 0;
  if (body.action !== 'delete' && body.action !== 'dismiss') fail(400, 'פעולה לא מוכרת');
  if (body.action === 'delete') {
    if (kind === 'topic') {
      if (await one(env, 'SELECT 1 AS x FROM topics WHERE id = ? AND deleted = 0', id)) await removeTopic(env, id, me);
    } else if (kind === 'message') await run(env, 'DELETE FROM messages WHERE id = ?', id);
    else await removeReply(env, id, me);
  }
  await closeReports(env, me, 'kind = ? AND target_id = ?', kind, id);
  return { ok: true };
}

const listTrash = async (env) => ({
  topics: await all(env, `SELECT t.id, t.type, t.title, substr(t.body, 1, 300) AS excerpt, t.deleted_at AS deletedAt,
      u.username AS author, d.username AS deletedBy
    FROM topics t JOIN users u ON u.id = t.user_id LEFT JOIN users d ON d.id = t.deleted_by
    WHERE t.deleted = 1 ORDER BY t.deleted_at DESC, t.id DESC LIMIT 200`),
});

const allSettings = async (env) => ({
  rules: await getSetting(env, 'rules', DEFAULT_RULES),
  banner: await getSetting(env, 'banner', ''),
  words: await getSetting(env, 'words', []),
});

function cleanList(value, name, maxItems, minLength, maxLength) {
  if (!Array.isArray(value)) fail(400, `${name}: בקשה לא תקינה`);
  const list = [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
  if (list.length > maxItems) fail(400, `${name}: אפשר עד ${maxItems} שורות`);
  if (list.some((v) => v.length < minLength || v.length > maxLength)) fail(400, `${name}: כל שורה בין ${minLength} ל-${maxLength} תווים`);
  return list;
}

async function saveSettings(env, body) {
  // בודקים הכול לפני ששומרים, כדי שלא יישמר חצי
  const changes = [];
  if (body.rules !== undefined) changes.push(['rules', cleanList(body.rules, 'חוקים', 40, 2, 300)]);
  if (body.banner !== undefined) {
    const banner = String(body.banner).trim();
    if (banner.length > 300) fail(400, 'באנר: אפשר עד 300 תווים');
    changes.push(['banner', banner]);
  }
  if (body.words !== undefined) changes.push(['words', cleanList(body.words, 'מילים חסומות', 500, 2, 40)]);
  for (const [key, value] of changes) await setSetting(env, key, value);
  return allSettings(env);
}

/* ---------- תמונות ---------- */

// התמונות נשמרות במסד הנתונים של הפורום. הדפדפן מקטין אותן לפני השליחה.
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
const IMAGE_NAME = /^[a-f0-9]{24}\.(jpg|png|gif|webp)$/;
// התמונה נשמרת כטקסט base64: כך העיבוד בשרת קל ונשאר בתוך מגבלות התוכנית החינמית
const MAX_IMAGE_CHARS = 1500000;
// בפועל התמונות תופסות במסד שליש יותר, ויש בו בחינם 500MB בסך הכול
const IMAGE_STORAGE = 300 * 1024 * 1024;

// מזהה את הסוג לפי תחילת הקובץ, ולא לפי מה שהדפדפן הצהיר
function imageExtension(bytes) {
  const has = (at, ...values) => values.every((value, i) => bytes[at + i] === value);
  if (has(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (has(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (has(0, 0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (has(0, 0x52, 0x49, 0x46, 0x46) && has(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return null;
}

const fromBase64 = (text) => (Uint8Array.fromBase64
  ? Uint8Array.fromBase64(text) : Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

const imageBytesUsed = async (env) => (await one(env, 'SELECT COALESCE(SUM(size), 0) AS n FROM uploads')).n;

async function uploadImage(env, request, me, origin) {
  await limit(env, `image:${me.id}`, 20, 60);
  await limit(env, `image-day:${me.id}`, 60, 1440);
  if (Number(request.headers.get('Content-Length')) > MAX_IMAGE_CHARS) fail(413, 'התמונה גדולה מדי');
  const data = await request.text();
  if (data.length > MAX_IMAGE_CHARS) fail(413, 'התמונה גדולה מדי');
  if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail(400, 'אפשר להעלות רק תמונות');
  const extension = imageExtension(fromBase64(data.slice(0, 16)));
  if (!extension) fail(400, 'אפשר להעלות רק תמונות');
  const size = data.length / 4 * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  if ((await imageBytesUsed(env)) + size > IMAGE_STORAGE) fail(507, 'אחסון התמונות מלא. פנו למנהל הפורום');
  const name = `${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${extension}`;
  // בתמונה מונפשת הבדיקה לא רואה את כל התמונות, ולכן היא תמיד נבדקת ידנית
  const reasons = extension === 'gif' ? ['תמונה מונפשת נבדקת ידנית']
    : await inspect(env, IMAGE_CHECKS, 'An image uploaded by a user to a forum.', { content_type: IMAGE_TYPES[extension], base64: data });
  const waiting = reasons.length ? await hold(env, 'image', me, { name }, reasons) : {};
  await run(env, 'INSERT INTO uploads (user_id, name, size, created_at, data, held) VALUES (?, ?, ?, ?, ?, ?)',
    me.id, name, size, Date.now(), data, reasons.length ? 1 : 0);
  return { url: `${origin}/api/img/${name}`, ...waiting };
}

// תמונת פרופיל מותרת למי שקיבל יותר מ-5 לייקים מאחרים
const AVATAR_LIKES = 5;
const AVATAR_COLORS = ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#009688', '#1b5e20', '#33691e', '#827717', '#e65100', '#ff5722', '#795548', '#607d8b', '#00bcd4', '#ffc107', '#8bc34a', '#9e9e9e', '#ad1457', '#004d40'];
// מוניטין: לייקים מאחרים על נושאים ועל תגובות
const likesFromOthers = async (env, userId) => (await one(env, `SELECT
  (SELECT COUNT(*) FROM likes l JOIN topics t ON t.id = l.topic_id WHERE t.user_id = ?1 AND t.deleted = 0 AND l.user_id != ?1) +
  (SELECT COUNT(*) FROM reply_likes l JOIN replies r ON r.id = l.reply_id JOIN topics t ON t.id = r.topic_id
    WHERE r.user_id = ?1 AND r.deleted = 0 AND t.deleted = 0 AND l.user_id != ?1) AS n`, userId)).n;

async function toggleReplyLike(env, id, me) {
  if (!(await one(env, 'SELECT 1 AS x FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.id = ? AND r.deleted = 0 AND t.deleted = 0', id))) fail(404, 'התגובה לא נמצאה');
  const removed = await run(env, 'DELETE FROM reply_likes WHERE reply_id = ? AND user_id = ?', id, me.id);
  const liked = !removed.meta.changes;
  if (liked) await run(env, 'INSERT OR IGNORE INTO reply_likes (reply_id, user_id, created_at) VALUES (?, ?, ?)', id, me.id, Date.now());
  if (liked) await run(env, 'DELETE FROM reply_dislikes WHERE reply_id = ? AND user_id = ?', id, me.id);
  const down = await one(env, 'SELECT COUNT(*) AS n, COALESCE(MAX(user_id = ?), 0) AS mine FROM reply_dislikes WHERE reply_id = ?', me.id, id);
  return { liked, likes: (await one(env, 'SELECT COUNT(*) AS n FROM reply_likes WHERE reply_id = ?', id)).n, disliked: down.mine, dislikes: down.n };
}

// תמונה שממתינה לאישור מנהל או נמחקה לא מופיעה ברשימה
async function listAvatars(env) {
  const rows = await all(env, `SELECT u.username, u.avatar FROM users u
    JOIN uploads p ON p.name = u.avatar AND p.user_id = u.id AND p.held = 0`);
  const colored = await all(env, 'SELECT username, color FROM users WHERE color IS NOT NULL');
  return { avatars: Object.fromEntries(rows.map((r) => [r.username, r.avatar])), colors: Object.fromEntries(colored.map((r) => [r.username, r.color])) };
}

async function setAvatar(env, me, name) {
  if (!name) {
    await run(env, 'UPDATE users SET avatar = NULL WHERE id = ?', me.id);
    return { ok: true };
  }
  if (!me.is_admin && (await likesFromOthers(env, me.id)) <= AVATAR_LIKES) fail(403, 'תמונת פרופיל אפשרית אחרי יותר מ-5 לייקים');
  const image = await one(env, 'SELECT held FROM uploads WHERE name = ? AND user_id = ?', name, me.id);
  if (!image) fail(404, 'התמונה לא נמצאה');
  await run(env, 'UPDATE users SET avatar = ? WHERE id = ?', name, me.id);
  return { ok: true, pending: !!image.held };
}

async function userProfile(env, u, me, countView) {
  if (countView && (!me || me.id !== u.id)) await run(env, 'UPDATE users SET views = views + 1 WHERE id = ?', u.id);
  const row = await one(env, `SELECT u.views, u.about, u.skills, u.last_seen AS lastSeen,
    (SELECT p.name FROM uploads p WHERE p.name = u.cover AND p.user_id = u.id AND p.held = 0) AS cover,
    (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0) AS topics,
    (SELECT COUNT(*) FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.user_id = u.id AND r.deleted = 0 AND t.deleted = 0) AS replies,
    (SELECT COUNT(*) FROM follows f WHERE f.user_id = u.id) AS followers,
    (SELECT COUNT(*) FROM follows f WHERE f.follower_id = u.id) AS following,
    EXISTS (SELECT 1 FROM follows f WHERE f.user_id = u.id AND f.follower_id = ?) AS followed
    FROM users u WHERE u.id = ?`, me ? me.id : 0, u.id);
  return { user: { username: u.username, createdAt: u.created_at, isAdmin: !!u.is_admin, isMod: !!u.is_mod, blocked: isBlocked(u),
    likes: await likesFromOthers(env, u.id), ...row, followed: !!row.followed, badges: await userBadges(env, u) } };
}

async function followList(env, u, kind) {
  const [mine, other] = kind === 'followers' ? ['user_id', 'follower_id'] : ['follower_id', 'user_id'];
  const rows = await all(env, `SELECT u.username FROM follows f JOIN users u ON u.id = f.${other}
    WHERE f.${mine} = ? ORDER BY f.created_at DESC LIMIT 200`, u.id);
  return { users: rows.map((r) => r.username) };
}

const userPosts = async (env, u) => ({ posts: await all(env, `SELECT t.id AS topicId, t.title, substr(r.body, 1, 300) AS body, r.created_at AS createdAt
  FROM replies r JOIN topics t ON t.id = r.topic_id WHERE r.user_id = ? AND r.deleted = 0 AND t.deleted = 0 ORDER BY r.id DESC LIMIT 50`, u.id) });

// עריכת הפרופיל שלי: טקסט "אודות" ותמונת נושא
async function setProfile(env, me, body, origin) {
  // צבע הרקע של האות פתוח לכולם
  if (typeof body.color === 'string') {
    if (!AVATAR_COLORS.includes(body.color)) fail(400, 'צבע לא מוכר');
    await run(env, 'UPDATE users SET color = ? WHERE id = ?', body.color, me.id);
  }
  if (typeof body.about === 'string') {
    const about = body.about.trim().slice(0, 500);
    if (about) {
      await limit(env, `about:${me.id}`, 10, 60);
      await checkWords(env, about);
      if (!isStaff(me) && hasLink(env, about, origin)) fail(400, 'אי אפשר להוסיף קישורים לטקסט "אודות"');
      const reasons = await inspectText(env, about);
      if (reasons.length) fail(400, `הטקסט לא נשמר: ${reasons.join(', ')}`);
    }
    await run(env, 'UPDATE users SET about = ? WHERE id = ?', about, me.id);
  }
  if (typeof body.skills === 'string') {
    // רשימה מופרדת בפסיקים, בלי כפילויות, עד 8 כישורים
    const skills = [...new Set(body.skills.split(/[,\n]/).map((s) => s.trim().slice(0, 30)).filter(Boolean))].slice(0, 8).join(', ');
    if (skills) {
      await limit(env, `skills:${me.id}`, 10, 60);
      await checkWords(env, skills);
      if (!isStaff(me) && hasLink(env, skills, origin)) fail(400, 'אי אפשר להוסיף קישורים לכישורים');
      const reasons = await inspectText(env, skills);
      if (reasons.length) fail(400, `הכישורים לא נשמרו: ${reasons.join(', ')}`);
    }
    await run(env, 'UPDATE users SET skills = ? WHERE id = ?', skills, me.id);
  }
  if (typeof body.cover === 'string') {
    if (!body.cover) {
      await run(env, 'UPDATE users SET cover = NULL WHERE id = ?', me.id);
      return { ok: true };
    }
    if (!me.is_admin && (await likesFromOthers(env, me.id)) <= AVATAR_LIKES) fail(403, 'תמונת נושא אפשרית אחרי יותר מ-5 לייקים');
    const image = await one(env, 'SELECT held FROM uploads WHERE name = ? AND user_id = ?', body.cover, me.id);
    if (!image) fail(404, 'התמונה לא נמצאה');
    await run(env, 'UPDATE users SET cover = ? WHERE id = ?', body.cover, me.id);
    return { ok: true, pending: !!image.held };
  }
  return { ok: true };
}

async function serveImage(env, name) {
  const image = IMAGE_NAME.test(name) && await one(env, 'SELECT data FROM uploads WHERE name = ? AND held = 0', name);
  if (!image) fail(404, 'התמונה לא נמצאה');
  return new Response(fromBase64(image.data), { headers: {
    'Content-Type': IMAGE_TYPES[name.split('.')[1]], 'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'cross-origin',
  } });
}

async function deleteImage(env, name, me) {
  const image = await one(env, 'SELECT user_id FROM uploads WHERE name = ?', name);
  if (!image) fail(404, 'התמונה לא נמצאה');
  if (image.user_id !== me.id && !isStaff(me)) fail(403, 'אפשר למחוק רק תמונה שלך');
  await run(env, 'DELETE FROM uploads WHERE name = ?', name);
  await run(env, "DELETE FROM pending WHERE kind = 'image' AND json_extract(data, '$.name') = ?", name);
  return { ok: true };
}

async function adminImages(env, url) {
  const page = Math.max(0, parseInt(url.searchParams.get('page'), 10) || 0);
  const rows = await all(env, `SELECT i.name, i.size, i.created_at AS createdAt, u.username
    FROM uploads i JOIN users u ON u.id = i.user_id WHERE i.held = 0 ORDER BY i.id DESC LIMIT 25 OFFSET ?`, page * 24);
  return {
    used: await imageBytesUsed(env), limit: IMAGE_STORAGE,
    images: rows.slice(0, 24).map((r) => ({ ...r, url: `${url.origin}/api/img/${r.name}` })), more: rows.length > 24,
  };
}

/* ---------- מצב שבת ---------- */

const JERUSALEM = { lat: 31.778, lon: 35.2354 };
const BEFORE_SUNSET_MS = 40 * 60000;
const AFTER_SUNSET_MS = 72 * 60000;
// ימים טובים בארץ ישראל
const YOM_TOV = { Tishri: [1, 2, 10, 15, 22], Nisan: [15, 21], Sivan: [6] };
const civilDate = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: 'numeric', day: 'numeric' });
const hebrewDate = new Intl.DateTimeFormat('en-US-u-ca-hebrew', { timeZone: 'Asia/Jerusalem', month: 'long', day: 'numeric' });
const dateParts = (format, time) => Object.fromEntries(format.formatToParts(time).map((p) => [p.type, p.value]));

// "יום" כאן הוא מספר הימים מאז 1970 של התאריך בירושלים
// זמן השקיעה בירושלים (נוסחת השקיעה המקובלת, בדיוק של כדקה)
function sunset(day) {
  const rad = Math.PI / 180;
  const noon = day + 2440588 - 2451545; // ימים מאז שנת 2000
  const solar = noon - JERUSALEM.lon / 360;
  const anomaly = ((357.5291 + 0.98560028 * solar) % 360) * rad;
  const center = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly);
  const longitude = ((anomaly / rad + center + 282.9372) % 360) * rad;
  const transit = solar + 0.0053 * Math.sin(anomaly) - 0.0069 * Math.sin(2 * longitude);
  const declination = Math.asin(Math.sin(longitude) * Math.sin(23.4397 * rad));
  const lat = JERUSALEM.lat * rad;
  const hourAngle = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat) * Math.sin(declination)) / (Math.cos(lat) * Math.cos(declination)));
  return Math.round((transit + hourAngle / (2 * Math.PI) + 2451545 - 2440587.5) * DAY_MS);
}

function holyDay(day) {
  if (new Date(day * DAY_MS).getUTCDay() === 6) return 'שבת';
  const { month, day: date } = dateParts(hebrewDate, day * DAY_MS + DAY_MS / 2);
  return YOM_TOV[month]?.includes(Number(date)) ? 'חג' : null;
}

// האם האתר סגור ברגע now, ואם כן מתי ייפתח. ימים קדושים צמודים מתאחדים
function shabbatStatus(now) {
  const { year, month, day: date } = dateParts(civilDate, now);
  const today = Date.UTC(year, month - 1, date) / DAY_MS;
  const entered = (day) => holyDay(day) && now >= sunset(day - 1) - BEFORE_SUNSET_MS;
  let day = entered(today + 1) ? today + 1 : entered(today) && now < sunset(today) + AFTER_SUNSET_MS ? today : null;
  if (day === null) return { closed: false, reason: null, opensAt: null };
  const reason = holyDay(day);
  while (holyDay(day + 1)) day++;
  return { closed: true, reason, opensAt: sunset(day) + AFTER_SUNSET_MS };
}

async function route(env, request, url) {
  const method = request.method;
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.shift() !== 'api') fail(404, 'לא נמצא');
  const [section, arg, sub] = parts;
  const id = Number(arg) || 0;
  const me = await currentUser(env, request);
  const needUser = () => me || fail(401, 'צריך להתחבר');
  const needStaff = () => { needUser(); if (!isStaff(me)) fail(403, 'רק לצוות הניהול'); };
  const needAdmin = () => { needUser(); if (!me.is_admin) fail(403, 'רק למנהל'); };
  // פעולות שיוצרות דרך כניסה לחשבון מותרות רק מהדפדפן, כדי שמפתח של אפליקציה לא ישרוד ניתוק
  const needBrowser = () => { needUser(); if (me.app_id) fail(403, 'את הפעולה הזאת אפשר לעשות רק מהדפדפן'); };
  const readBody = async () => {
    const raw = await request.text();
    if (raw.length > 40000) fail(413, 'הטקסט ארוך מדי');
    try { return JSON.parse(raw) || {}; } catch { return fail(400, 'בקשה לא תקינה'); }
  };
  const ip = clientIp(request);

  if (method === 'POST' && section === 'register') {
    const body = await readBody();
    const { username, key } = authInput(body);
    if (username.length < 3 || username.length > 16) fail(400, 'שם משתמש: בין 3 ל-16 תווים');
    await limit(env, `register:${await sha256(ip)}`, 10, 60);
    if (await bannedWord(env, username.replace(/[_-]/g, ' '))) fail(400, 'שם המשתמש הזה לא מאושר בפורום');
    if (await one(env, 'SELECT 1 AS x FROM users WHERE username = ?', username)) fail(409, 'שם המשתמש תפוס');
    const verifiedPhone = phoneRequired(env) ? await checkPhoneCode(env, body) : null;
    const salt = randomHex(16);
    // המשתמש הראשון שנרשם הוא מנהל הפורום
    await run(env, `INSERT INTO users (username, pass_hash, salt, is_admin, created_at)
      VALUES (?, ?, ?, (SELECT CASE WHEN EXISTS (SELECT 1 FROM users) THEN 0 ELSE 1 END), ?)`,
      username, await sha256(salt + key), salt, Date.now());
    const user = await findUser(env, username);
    if (verifiedPhone) {
      await run(env, 'INSERT INTO user_phones (phone_hash, user_id) VALUES (?, ?)', verifiedPhone, user.id);
      await run(env, 'DELETE FROM phone_codes WHERE phone_hash = ?', verifiedPhone);
    }
    return startSession(env, user);
  }

  // גם התנתקות של אפליקציה. מוחקים רק את החיבור של המפתח שנשלח
  if (method === 'POST' && (section === 'logout' || (section === 'app' && arg === 'logout'))) {
    const token = bearer(request);
    if (token) {
      const hash = await sha256(token);
      await run(env, 'DELETE FROM app_devices WHERE token_hash = ?', hash);
      if (section === 'logout') await run(env, 'DELETE FROM sessions WHERE token_hash = ?', hash);
    }
    return { ok: true };
  }
  if (section === 'app') return appRoute(env, { method, arg, sub, me, ip, readBody, needUser, needBrowser });

  if (method === 'GET' && section === 'signup') {
    return { phoneRequired: phoneRequired(env), callTo: phoneRequired(env) ? env.VERIFY_PHONE : null, googleClientId: env.GOOGLE_CLIENT_ID || null };
  }

  // התחברות עם גוגל: רק למי שכבר נרשם ושייך את החשבון בעצמו
  if (method === 'POST' && section === 'google' && arg === 'login') {
    await limit(env, `google:${await sha256(ip)}`, 20, 15);
    const sub = await googleSub(env, (await readBody()).credential);
    const user = await one(env, 'SELECT * FROM users WHERE google_sub = ?', sub);
    if (!user) fail(404, 'החשבון הזה לא משויך לאתר. התחברו בדרך הרגילה (שם משתמש וסיסמה), ובדף הפרופיל הפעילו את ההתחברות עם גוגל');
    if (isBlocked(user)) fail(403, blockMessage(user));
    return startSession(env, user);
  }
  if (method === 'POST' && section === 'google' && arg === 'link') {
    needBrowser();
    await limit(env, `google-link:${me.id}`, 10, 15);
    const sub = await googleSub(env, (await readBody()).credential);
    if (await one(env, 'SELECT 1 AS x FROM users WHERE google_sub = ? AND id != ?', sub, me.id)) fail(409, 'חשבון הגוגל הזה כבר משויך למשתמש אחר');
    await run(env, 'UPDATE users SET google_sub = ? WHERE id = ?', sub, me.id);
    return { ok: true };
  }
  if (method === 'POST' && section === 'google' && arg === 'unlink') {
    needBrowser();
    await run(env, 'UPDATE users SET google_sub = NULL WHERE id = ?', me.id);
    return { ok: true };
  }

  if (method === 'POST' && section === 'login') {
    const { username, key } = authInput(await readBody());
    await limit(env, `login:${await sha256(ip + username.toLowerCase())}`, 10, 15);
    const user = await one(env, 'SELECT * FROM users WHERE username = ?', username);
    if (!user || (await sha256(user.salt + key)) !== user.pass_hash) fail(401, 'שם משתמש או סיסמה שגויים');
    if (isBlocked(user)) fail(403, blockMessage(user));
    return startSession(env, user);
  }

  if (method === 'GET' && section === 'me') {
    if (!me) return { user: null, unreadNotifications: 0, unreadMessages: 0, banner: await getSetting(env, 'banner', ''), warnings: [], openReports: 0, openPending: 0 };
    // כל השאילתות יוצאות יחד ולא אחת אחרי השנייה
    const [banner, row, warnings, openReports, openPending] = await Promise.all([
      getSetting(env, 'banner', ''),
      one(env, `SELECT
        (SELECT COUNT(*) FROM notifications n JOIN topics t ON t.id = n.topic_id WHERE n.user_id = ? AND n.is_read = 0 AND t.deleted = 0) AS n,
        (SELECT COUNT(*) FROM messages WHERE to_id = ? AND is_read = 0) AS m`, me.id, me.id),
      all(env, 'SELECT id, reason, created_at AS createdAt FROM warnings WHERE user_id = ? AND seen = 0 ORDER BY id LIMIT 10', me.id),
      isStaff(me) ? openReportCount(env, me) : 0,
      isStaff(me) ? pendingCount(env, me) : 0,
    ]);
    return { user: publicUser(me), unreadNotifications: row.n, unreadMessages: row.m, banner, warnings, openReports, openPending };
  }

  if (section === 'profile' && method === 'POST') { needUser(); return setProfile(env, me, await readBody(), url.origin); }

  if (method === 'GET' && section === 'status') return shabbatStatus(Date.now());
  if (method === 'GET' && section === 'highlights') return highlights(env, me);
  if (method === 'GET' && section === 'similar') return similarIdeas(env, url.searchParams.get('q') || '');
  if (method === 'GET' && section === 'random') return randomIdea(env);
  if (method === 'GET' && section === 'leaders') return leaders(env);

  if (section === 'avatars') {
    if (method === 'GET') return listAvatars(env);
    if (method === 'POST') { needUser(); return setAvatar(env, me, String((await readBody()).name || '')); }
  }

  if (method === 'POST' && section === 'images') {
    needUser();
    return uploadImage(env, request, me, url.origin);
  }
  if (method === 'DELETE' && section === 'img') {
    needUser();
    return deleteImage(env, arg || '', me);
  }

  if (method === 'GET' && section === 'site') {
    const [rules, agreed] = await Promise.all([
      getSetting(env, 'rules', DEFAULT_RULES),
      ipHash(env, ip).then((hash) => one(env, 'SELECT 1 AS x FROM agreed_ips WHERE ip_hash = ?', hash)),
    ]);
    return { rules, agreed: !!agreed, googleClientId: env.GOOGLE_CLIENT_ID || null };
  }
  if (method === 'POST' && section === 'agree') {
    await run(env, 'INSERT OR IGNORE INTO agreed_ips (ip_hash, created_at) VALUES (?, ?)', await ipHash(env, ip), Date.now());
    return { ok: true };
  }

  if (method === 'POST' && section === 'warnings' && sub === 'seen') {
    needUser();
    await run(env, 'UPDATE warnings SET seen = 1 WHERE id = ? AND user_id = ?', id, me.id);
    return { ok: true };
  }

  if (method === 'POST' && section === 'reports') {
    needUser();
    return addReport(env, await readBody(), me);
  }

  if (section === 'admin') {
    needStaff();
    if (method === 'GET' && arg === 'stats') return adminStats(env, url, me);
    if (method === 'GET' && arg === 'pending') return sub ? pendingImage(env, Number(sub)) : listPending(env, me);
    if (method === 'POST' && arg === 'pending') return handlePending(env, await readBody(), me);
    if (method === 'GET' && arg === 'messages') { needAdmin(); return adminMessages(env, url); }
    if (method === 'GET' && arg === 'users') return adminUsers(env, url);
    if (method === 'GET' && arg === 'reports') return listReports(env, me);
    if (method === 'POST' && arg === 'reports') return handleReport(env, await readBody(), me);
    if (method === 'GET' && arg === 'trash') return listTrash(env);
    if (method === 'GET' && arg === 'images') return adminImages(env, url);
    if (arg === 'settings') {
      needAdmin();
      if (method === 'GET') return allSettings(env);
      if (method === 'POST') return saveSettings(env, await readBody());
    }
    fail(404, 'לא נמצא');
  }

  if (section === 'topics') {
    if (!arg) {
      if (method === 'GET') return listTopics(env, url.searchParams, me);
      if (method === 'POST') { needUser(); return createTopic(env, await readBody(), me, url.origin); }
    }
    if (method === 'GET' && sub === 'viewers') return topicViewers(env, id, me);
    if (method === 'GET' && !sub) return getTopic(env, id, me, url.searchParams.get('view') === '1');
    needUser();
    if (method === 'POST' && sub === 'like') return toggleLike(env, id, me);
    if (method === 'POST' && sub === 'dislike') return toggleDislike(env, 'topic', id, me);
    if (method === 'POST' && sub === 'replies') return addReply(env, id, await readBody(), me, url.origin);
    if (method === 'POST' && ['need', 'claim', 'follow', 'save'].includes(sub)) return markTopic(env, id, sub, me);
    if (method === 'POST' && sub === 'solve') return solveTopic(env, id, await readBody(), me);
    if (method === 'POST' && (sub === 'pin' || sub === 'lock')) {
      needStaff();
      await findTopic(env, id);
      const on = (await readBody()).on ? 1 : 0;
      await run(env, `UPDATE topics SET ${sub === 'pin' ? 'pinned' : 'locked'} = ? WHERE id = ?`, on, id);
      return { ok: true };
    }
    if (method === 'POST' && sub === 'restore') {
      needStaff();
      const result = await run(env, 'UPDATE topics SET deleted = 0, deleted_at = NULL, deleted_by = NULL WHERE id = ? AND deleted = 1', id);
      if (!result.meta.changes) fail(404, 'הנושא לא נמצא בסל המיחזור');
      return { ok: true };
    }
    if (method === 'PUT' && !sub) {
      const topic = await findTopic(env, id);
      if (topic.user_id !== me.id && !me.is_admin) fail(403, 'אפשר לערוך רק נושא שלך');
      return editTopic(env, topic, await readBody(), me, url.origin);
    }
    if (method === 'DELETE' && !sub) {
      const topic = await findTopic(env, id);
      if (topic.user_id !== me.id && !isStaff(me)) fail(403, 'אפשר למחוק רק נושא שלך');
      await removeTopic(env, id, me);
      return { ok: true };
    }
  }

  if (section === 'replies' && method === 'POST' && sub === 'fixed') { needUser(); return toggleFixed(env, id, me); }
  if (section === 'replies' && method === 'POST' && sub === 'like') { needUser(); return toggleReplyLike(env, id, me); }
  if (section === 'replies' && method === 'POST' && sub === 'dislike') { needUser(); return toggleDislike(env, 'reply', id, me); }
  if (section === 'replies' && method === 'DELETE') {
    needUser();
    const reply = (await one(env, 'SELECT * FROM replies WHERE id = ? AND deleted = 0', id)) || fail(404, 'התגובה לא נמצאה');
    if (reply.user_id !== me.id && !isStaff(me)) fail(403, 'אפשר למחוק רק תגובה שלך');
    await removeReply(env, id, me);
    return { ok: true };
  }

  if (section === 'users') {
    if (method === 'GET' && !arg) {
      const search = (url.searchParams.get('q') || '').trim().slice(0, 20).replace(/[!%_]/g, '!$&');
      return {
        users: await all(env, `SELECT u.username, u.created_at AS createdAt, u.is_admin AS isAdmin, u.is_mod AS isMod,
            (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0 AND t.type = 'idea') AS ideas,
            (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0 AND t.type = 'dev') AS developments,
            (SELECT COUNT(*) FROM likes l JOIN topics t ON t.id = l.topic_id WHERE t.user_id = u.id AND t.deleted = 0) AS likes
          FROM users u WHERE (u.blocked = 0 OR (u.blocked_until > 0 AND u.blocked_until <= ?)) AND u.username LIKE ? ESCAPE '!'
          ORDER BY developments DESC, likes DESC, u.id LIMIT 200`, Date.now(), `%${search}%`),
      };
    }
    if (method === 'GET') {
      const u = await findUser(env, arg);
      if (sub === 'followers' || sub === 'following') return followList(env, u, sub);
      if (sub === 'posts') return userPosts(env, u);
      return userProfile(env, u, me, url.searchParams.get('view') === '1');
    }
    if (method === 'POST' && sub === 'follow') {
      needUser();
      const target = await findUser(env, arg);
      if (target.id === me.id) fail(400, 'אי אפשר לעקוב אחרי עצמכם');
      if ((await readBody()).on) await run(env, 'INSERT OR IGNORE INTO follows (follower_id, user_id, created_at) VALUES (?, ?, ?)', me.id, target.id, Date.now());
      else await run(env, 'DELETE FROM follows WHERE follower_id = ? AND user_id = ?', me.id, target.id);
      return { ok: true };
    }
    if (method === 'POST' && sub === 'warn') {
      needStaff();
      const target = await findUser(env, arg);
      needAuthority(me, target);
      const reason = text((await readBody()).reason, 'סיבה', 3, 500);
      await limit(env, `warn:${me.id}`, 30, 10);
      await run(env, 'INSERT INTO warnings (user_id, by_id, reason, created_at) VALUES (?, ?, ?, ?)', target.id, me.id, reason, Date.now());
      return { ok: true };
    }
    if (method === 'POST' && sub === 'block') {
      needStaff();
      const target = await findUser(env, arg);
      needAuthority(me, target);
      // חסימה ללא הגבלת זמן היא החלטה של מנהל, ורק מנהל משנה אותה
      if (isBlocked(target) && !target.blocked_until && !me.is_admin) fail(403, 'רק מנהל יכול לשנות חסימה ללא הגבלת זמן');
      const body = await readBody();
      if (body.blocked === false) {
        await run(env, "UPDATE users SET blocked = 0, blocked_until = 0, block_reason = '' WHERE id = ?", target.id);
        return { blocked: false };
      }
      const days = Number(body.days || 0);
      if (!BLOCK_DAYS.includes(days)) fail(400, 'משך החסימה לא תקין');
      if (!days && !me.is_admin) fail(403, 'רק מנהל יכול לחסום ללא הגבלת זמן');
      await run(env, 'UPDATE users SET blocked = 1, blocked_until = ?, block_reason = ? WHERE id = ?',
        days ? Date.now() + days * DAY_MS : 0, String(body.reason || '').trim().slice(0, 300), target.id);
      await run(env, 'DELETE FROM sessions WHERE user_id = ?', target.id);
      await run(env, 'DELETE FROM app_devices WHERE user_id = ?', target.id);
      await run(env, 'DELETE FROM app_codes WHERE user_id = ?', target.id);
      return { blocked: true };
    }
    if (method === 'POST' && sub === 'role') {
      needAdmin();
      const target = await findUser(env, arg);
      if (target.id === me.id) fail(400, 'אי אפשר לשנות את התפקיד של עצמך');
      const { role } = await readBody();
      if (!['user', 'mod', 'admin'].includes(role)) fail(400, 'תפקיד לא מוכר');
      if (role !== 'user' && isBlocked(target)) fail(400, 'המשתמש חסום. קודם מבטלים את החסימה');
      await run(env, 'UPDATE users SET is_admin = ?, is_mod = ? WHERE id = ?', role === 'admin' ? 1 : 0, role === 'mod' ? 1 : 0, target.id);
      return { role };
    }
  }

  if (section === 'notifications') {
    needUser();
    if (method === 'GET') {
      return {
        notifications: await all(env, `SELECT n.id, n.type, n.topic_id AS topicId, n.is_read AS isRead, n.created_at AS createdAt,
            a.username AS actor, t.title FROM notifications n JOIN users a ON a.id = n.actor_id JOIN topics t ON t.id = n.topic_id
          WHERE n.user_id = ? AND t.deleted = 0 ORDER BY n.id DESC LIMIT 60`, me.id),
      };
    }
    if (method === 'POST' && arg === 'read') {
      const body = await readBody();
      if (body.id) await run(env, 'UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?', me.id, Number(body.id));
      else await run(env, 'UPDATE notifications SET is_read = 1 WHERE user_id = ?', me.id);
      return { ok: true };
    }
  }

  if (section === 'chats') {
    needUser();
    if (method === 'GET' && !arg) {
      return {
        chats: await all(env, `SELECT u.username, m.body, m.created_at AS createdAt, m.from_id = ? AS mine,
            (SELECT COUNT(*) FROM messages x WHERE x.from_id = u.id AND x.to_id = ? AND x.is_read = 0) AS unread
          FROM (SELECT MAX(id) AS id, CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other
                FROM messages WHERE from_id = ? OR to_id = ? GROUP BY other) last
          JOIN messages m ON m.id = last.id JOIN users u ON u.id = last.other ORDER BY m.id DESC LIMIT 100`,
          me.id, me.id, me.id, me.id, me.id),
      };
    }
    const other = await findUser(env, arg);
    if (other.id === me.id) fail(400, 'אי אפשר לשלוח הודעה לעצמך');
    if (method === 'GET') {
      await run(env, 'UPDATE messages SET is_read = 1 WHERE from_id = ? AND to_id = ? AND is_read = 0', other.id, me.id);
      const rows = await all(env, `SELECT id, body, created_at AS createdAt, from_id = ? AS mine FROM messages
        WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 200`,
        me.id, me.id, other.id, other.id, me.id);
      const waiting = await all(env, `SELECT data, created_at AS createdAt FROM pending
        WHERE kind = 'message' AND user_id = ? AND json_extract(data, '$.toId') = ? ORDER BY id`, me.id, other.id);
      return {
        username: other.username, messages: rows.reverse(),
        waiting: waiting.map((w) => ({ body: JSON.parse(w.data).content, createdAt: w.createdAt })),
      };
    }
    if (method === 'POST') {
      const content = text((await readBody()).body, 'הודעה', 1, 2000);
      if (isBlocked(other)) fail(400, 'המשתמש חסום');
      await checkWords(env, content);
      await limit(env, `msg:${me.id}`, 60, 10);
      const reasons = await inspectText(env, content);
      // בשבוע הראשון כל הודעה פרטית של חבר חדש מחכה לאישור מנהל
      if (!isStaff(me) && Date.now() - me.created_at < NEW_MEMBER_MS) reasons.push('השבוע הראשון של המשתמש');
      if (reasons.length) return hold(env, 'message', me, { toId: other.id, content }, reasons);
      await run(env, 'INSERT INTO messages (from_id, to_id, body, created_at) VALUES (?, ?, ?, ?)', me.id, other.id, content, Date.now());
      return { ok: true };
    }
  }

  return fail(404, 'לא נמצא');
}

export default {
  async fetch(request, env) {
    const headers = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    try {
      const url = new URL(request.url);
      // בשבת ובחג רק קוראים. אימות הטלפון לא משתנה
      if (request.method !== 'GET' && url.pathname !== '/api/yemot') {
        const { closed, opensAt } = shabbatStatus(Date.now());
        if (closed) return reply({ error: 'האתר סגור בשבת ובחג', closed, opensAt }, 503);
      }
      if (!env.DB) fail(500, 'חסר חיבור למסד הנתונים: צריך להוסיף Binding מסוג D1 בשם DB');
      if (!schemaReady) {
        await prepareDatabase(env);
        schemaReady = true;
      }
      if (url.pathname === '/api/yemot') return await yemotCall(env, request, url);
      if (request.method === 'GET' && url.pathname.startsWith('/api/img/')) return await serveImage(env, url.pathname.slice('/api/img/'.length));
      return reply(await route(env, request, url));
    } catch (error) {
      if (error instanceof HttpError) return reply({ error: error.message }, error.status);
      console.error(error);
      return reply({ error: 'שגיאה בשרת' }, 500);
    }
  },
};
