// פורום צמיחה: השרת (Cloudflare Worker + D1)
// צריך חיבור D1 בשם DB. הטבלאות נוצרות לבד בפעם הראשונה.
// אימות טלפון (אופציונלי): שני Secrets בשם VERIFY_PHONE (מספר המערכת בימות המשיח) ו-YEMOT_SECRET (סיסמה שאתם בוחרים).
// אופציונלי: משתנה ALLOWED_ORIGIN (למשל https://name.github.io) כדי שרק האתר שלך יוכל לפנות לשרת מדפדפן.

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
  `CREATE TABLE IF NOT EXISTS rate (k TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS rate_k ON rate (k, created_at)`,
  `CREATE TABLE IF NOT EXISTS phone_codes (phone_hash TEXT PRIMARY KEY, code TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS user_phones (phone_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL)`,
];

const TAGS = ['אתר', 'אפליקציה', 'תוכנה למחשב', 'תוסף', 'אחר'];
const PAGE_SIZE = 20;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

let schemaReady = false;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

const q = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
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
  const row = await one(env, 'SELECT COUNT(*) AS n FROM rate WHERE k = ? AND created_at > ?', key, now - minutes * 60000);
  if (row.n >= max) fail(429, 'יותר מדי פעולות. נסה שוב בעוד כמה דקות');
  await run(env, 'INSERT INTO rate (k, created_at) VALUES (?, ?)', key, now);
  if (Math.random() < 0.01) await run(env, 'DELETE FROM rate WHERE created_at < ?', now - 86400000);
}

const publicUser = (u) => u && ({ username: u.username, isAdmin: !!u.is_admin });
const bearer = (request) => (request.headers.get('Authorization') || '').replace(/^Bearer /, '');

async function currentUser(env, request) {
  const token = bearer(request);
  if (!token) return null;
  return one(env, `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.blocked = 0`, await sha256(token), Date.now());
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

const TOPIC_COLUMNS = `t.id, t.type, t.title, t.tag, t.link, t.idea_id AS ideaId, t.created_at AS createdAt, t.updated_at AS updatedAt,
  t.last_activity AS lastActivity, t.views, u.username AS author,
  (SELECT COUNT(*) FROM likes l WHERE l.topic_id = t.id) AS likes,
  (SELECT COUNT(*) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0) AS replies,
  (SELECT COUNT(*) FROM topics d WHERE d.idea_id = t.id AND d.deleted = 0) AS developments,
  EXISTS (SELECT 1 FROM likes l WHERE l.topic_id = t.id AND l.user_id = ?) AS liked`;

async function listTopics(env, params, me) {
  const where = ['t.deleted = 0'];
  const args = [me ? me.id : 0];
  const type = params.get('type');
  if (type === 'idea' || type === 'dev') { where.push('t.type = ?'); args.push(type); }
  if (params.get('user')) { where.push('u.username = ?'); args.push(params.get('user')); }
  if (TAGS.includes(params.get('tag'))) { where.push('t.tag = ?'); args.push(params.get('tag')); }
  const search = (params.get('q') || '').trim().slice(0, 60);
  if (search) {
    where.push(`(t.title LIKE ? ESCAPE '!' OR t.body LIKE ? ESCAPE '!')`);
    const like = `%${search.replace(/[!%_]/g, '!$&')}%`;
    args.push(like, like);
  }
  if (params.get('open') === '1') where.push('NOT EXISTS (SELECT 1 FROM topics d WHERE d.idea_id = t.id AND d.deleted = 0)');
  const order = { new: 't.created_at DESC', likes: 'likes DESC, t.created_at DESC', active: 't.last_activity DESC' }[params.get('sort')]
    || 't.last_activity DESC';
  const page = Math.max(0, parseInt(params.get('page'), 10) || 0);
  const rows = await all(env, `SELECT ${TOPIC_COLUMNS},
      (SELECT substr(r.body, 1, 120) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReply,
      (SELECT ru.username FROM replies r JOIN users ru ON ru.id = r.user_id WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReplyBy
    FROM topics t JOIN users u ON u.id = t.user_id WHERE ${where.join(' AND ')} ORDER BY ${order}, t.id DESC LIMIT ? OFFSET ?`,
    ...args, PAGE_SIZE + 1, page * PAGE_SIZE);
  return { topics: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

async function findTopic(env, id) {
  return (await one(env, 'SELECT * FROM topics WHERE id = ? AND deleted = 0', id)) || fail(404, 'הנושא לא נמצא');
}

async function getTopic(env, id, me, countView) {
  if (countView) await run(env, 'UPDATE topics SET views = views + 1 WHERE id = ? AND deleted = 0', id);
  const topic = await one(env, `SELECT ${TOPIC_COLUMNS}, t.body FROM topics t JOIN users u ON u.id = t.user_id
    WHERE t.id = ? AND t.deleted = 0`, me ? me.id : 0, id);
  if (!topic) fail(404, 'הנושא לא נמצא');
  const replies = await all(env, `SELECT r.id, r.body, r.created_at AS createdAt, u.username AS author
    FROM replies r JOIN users u ON u.id = r.user_id WHERE r.topic_id = ? AND r.deleted = 0 ORDER BY r.id LIMIT 500`, id);
  const developments = await all(env, `SELECT t.id, t.title, t.link, u.username AS author FROM topics t JOIN users u ON u.id = t.user_id
    WHERE t.idea_id = ? AND t.deleted = 0 ORDER BY t.id`, id);
  const idea = topic.ideaId
    ? await one(env, 'SELECT id, title FROM topics WHERE id = ? AND deleted = 0', topic.ideaId) : null;
  return { topic, replies, developments, idea };
}

async function notify(env, userId, actorId, type, topicId) {
  if (userId === actorId) return;
  await run(env, 'INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at) VALUES (?, ?, ?, ?, ?)',
    userId, actorId, type, topicId, Date.now());
}

async function createTopic(env, body, me) {
  const type = body.type === 'dev' ? 'dev' : 'idea';
  const title = text(body.title, 'כותרת', 4, 120);
  const content = text(body.body, 'תוכן', 10, 8000);
  const tag = TAGS.includes(body.tag) ? body.tag : 'אחר';
  let url = '';
  let idea = null;
  if (type === 'dev') {
    idea = await one(env, `SELECT id, user_id FROM topics WHERE id = ? AND type = 'idea' AND deleted = 0`, Number(body.ideaId) || 0);
    if (!idea) fail(400, 'צריך לתייג את הרעיון שפיתחת');
    url = link(body.link);
  }
  await limit(env, `topic:${me.id}`, 10, 60);
  const now = Date.now();
  const result = await run(env, `INSERT INTO topics (type, title, body, tag, link, idea_id, user_id, created_at, updated_at, last_activity)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, type, title, content, tag, url, idea ? idea.id : null, me.id, now, now, now);
  const id = result.meta.last_row_id;
  if (idea) {
    await run(env, 'UPDATE topics SET last_activity = ? WHERE id = ?', now, idea.id);
    // מודיעים לבעל הרעיון ולכל מי שעשה לו לייק
    await run(env, `INSERT INTO notifications (user_id, actor_id, type, topic_id, created_at)
      SELECT uid, ?, 'dev', ?, ? FROM (SELECT user_id AS uid FROM likes WHERE topic_id = ? UNION SELECT ?) WHERE uid <> ?`,
      me.id, id, now, idea.id, idea.user_id, me.id);
  }
  return { id };
}

async function toggleLike(env, id, me) {
  const topic = await findTopic(env, id);
  await limit(env, `like:${me.id}`, 120, 10);
  const removed = await run(env, 'DELETE FROM likes WHERE topic_id = ? AND user_id = ?', id, me.id);
  const liked = !removed.meta.changes;
  if (liked) await run(env, 'INSERT OR IGNORE INTO likes (topic_id, user_id, created_at) VALUES (?, ?, ?)', id, me.id, Date.now());
  await run(env, `DELETE FROM notifications WHERE type = 'like' AND actor_id = ? AND topic_id = ? AND is_read = 0`, me.id, id);
  if (liked) await notify(env, topic.user_id, me.id, 'like', id);
  const row = await one(env, 'SELECT COUNT(*) AS n FROM likes WHERE topic_id = ?', id);
  return { liked, likes: row.n };
}

async function addReply(env, id, body, me) {
  const topic = await findTopic(env, id);
  const content = text(body.body, 'תגובה', 1, 4000);
  await limit(env, `reply:${me.id}`, 30, 10);
  const now = Date.now();
  await run(env, 'INSERT INTO replies (topic_id, user_id, body, created_at) VALUES (?, ?, ?, ?)', id, me.id, content, now);
  await run(env, 'UPDATE topics SET last_activity = ? WHERE id = ?', now, id);
  await notify(env, topic.user_id, me.id, 'reply', id);
  // תיוג @שם בתוך תגובה
  const names = [...new Set([...content.matchAll(/@([\p{L}\p{N}_-]{2,20})/gu)].map((m) => m[1]))].slice(0, 5);
  for (const name of names) {
    const user = await one(env, 'SELECT id FROM users WHERE username = ?', name);
    if (user && user.id !== topic.user_id) await notify(env, user.id, me.id, 'mention', id);
  }
  return { ok: true };
}

const findUser = async (env, name) =>
  (await one(env, 'SELECT * FROM users WHERE username = ?', name || '')) || fail(404, 'המשתמש לא נמצא');

async function route(env, request, url) {
  const method = request.method;
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.shift() !== 'api') fail(404, 'לא נמצא');
  const [section, arg, sub] = parts;
  const id = Number(arg) || 0;
  const me = await currentUser(env, request);
  const needUser = () => me || fail(401, 'צריך להתחבר');
  const readBody = async () => {
    const raw = await request.text();
    if (raw.length > 40000) fail(413, 'הטקסט ארוך מדי');
    try { return JSON.parse(raw) || {}; } catch { return fail(400, 'בקשה לא תקינה'); }
  };
  const ip = request.headers.get('CF-Connecting-IP') || 'local';

  if (method === 'POST' && section === 'register') {
    const body = await readBody();
    const { username, key } = authInput(body);
    if (username.length < 3 || username.length > 16) fail(400, 'שם משתמש: בין 3 ל-16 תווים');
    await limit(env, `register:${await sha256(ip)}`, 10, 60);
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

  if (method === 'GET' && section === 'signup') return { phoneRequired: phoneRequired(env), callTo: phoneRequired(env) ? env.VERIFY_PHONE : null };

  if (method === 'POST' && section === 'login') {
    const { username, key } = authInput(await readBody());
    await limit(env, `login:${await sha256(ip + username.toLowerCase())}`, 10, 15);
    const user = await one(env, 'SELECT * FROM users WHERE username = ?', username);
    if (!user || (await sha256(user.salt + key)) !== user.pass_hash) fail(401, 'שם משתמש או סיסמה שגויים');
    if (user.blocked) fail(403, 'המשתמש חסום');
    return startSession(env, user);
  }

  if (method === 'POST' && section === 'logout') {
    const token = bearer(request);
    if (token) await run(env, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(token));
    return { ok: true };
  }

  if (method === 'GET' && section === 'me') {
    if (!me) return { user: null, unreadNotifications: 0, unreadMessages: 0 };
    const row = await one(env, `SELECT
      (SELECT COUNT(*) FROM notifications n JOIN topics t ON t.id = n.topic_id WHERE n.user_id = ? AND n.is_read = 0 AND t.deleted = 0) AS n,
      (SELECT COUNT(*) FROM messages WHERE to_id = ? AND is_read = 0) AS m`, me.id, me.id);
    return { user: publicUser(me), unreadNotifications: row.n, unreadMessages: row.m };
  }

  if (section === 'topics') {
    if (!arg) {
      if (method === 'GET') return listTopics(env, url.searchParams, me);
      if (method === 'POST') { needUser(); return createTopic(env, await readBody(), me); }
    }
    if (method === 'GET' && !sub) return getTopic(env, id, me, url.searchParams.get('view') === '1');
    needUser();
    if (method === 'POST' && sub === 'like') return toggleLike(env, id, me);
    if (method === 'POST' && sub === 'replies') return addReply(env, id, await readBody(), me);
    if (method === 'PUT' && !sub) {
      const topic = await findTopic(env, id);
      if (topic.user_id !== me.id && !me.is_admin) fail(403, 'אפשר לערוך רק נושא שלך');
      const body = await readBody();
      await run(env, 'UPDATE topics SET title = ?, body = ?, tag = ?, link = ?, updated_at = ? WHERE id = ?',
        text(body.title, 'כותרת', 4, 120), text(body.body, 'תוכן', 10, 8000),
        TAGS.includes(body.tag) ? body.tag : topic.tag, topic.type === 'dev' ? link(body.link) : '', Date.now(), id);
      return { id };
    }
    if (method === 'DELETE' && !sub) {
      const topic = await findTopic(env, id);
      if (topic.user_id !== me.id && !me.is_admin) fail(403, 'אפשר למחוק רק נושא שלך');
      await run(env, 'UPDATE topics SET deleted = 1 WHERE id = ?', id);
      await run(env, 'DELETE FROM notifications WHERE topic_id = ?', id);
      return { ok: true };
    }
  }

  if (section === 'replies' && method === 'DELETE') {
    needUser();
    const reply = (await one(env, 'SELECT * FROM replies WHERE id = ? AND deleted = 0', id)) || fail(404, 'התגובה לא נמצאה');
    if (reply.user_id !== me.id && !me.is_admin) fail(403, 'אפשר למחוק רק תגובה שלך');
    await run(env, 'UPDATE replies SET deleted = 1 WHERE id = ?', id);
    return { ok: true };
  }

  if (section === 'users') {
    if (method === 'GET' && !arg) {
      const search = (url.searchParams.get('q') || '').trim().slice(0, 20).replace(/[!%_]/g, '!$&');
      return {
        users: await all(env, `SELECT u.username, u.created_at AS createdAt, u.is_admin AS isAdmin,
            (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0 AND t.type = 'idea') AS ideas,
            (SELECT COUNT(*) FROM topics t WHERE t.user_id = u.id AND t.deleted = 0 AND t.type = 'dev') AS developments,
            (SELECT COUNT(*) FROM likes l JOIN topics t ON t.id = l.topic_id WHERE t.user_id = u.id AND t.deleted = 0) AS likes
          FROM users u WHERE u.blocked = 0 AND u.username LIKE ? ESCAPE '!'
          ORDER BY developments DESC, likes DESC, u.id LIMIT 200`, `%${search}%`),
      };
    }
    if (method === 'GET') {
      const u = await findUser(env, arg);
      return { user: { username: u.username, createdAt: u.created_at, isAdmin: !!u.is_admin, blocked: !!u.blocked } };
    }
    if (method === 'POST' && sub === 'block') {
      needUser();
      if (!me.is_admin) fail(403, 'רק מנהל יכול לחסום');
      const target = await findUser(env, arg);
      if (target.is_admin) fail(400, 'אי אפשר לחסום מנהל');
      const blocked = (await readBody()).blocked ? 1 : 0;
      await run(env, 'UPDATE users SET blocked = ? WHERE id = ?', blocked, target.id);
      if (blocked) await run(env, 'DELETE FROM sessions WHERE user_id = ?', target.id);
      return { blocked: !!blocked };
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
      return { username: other.username, messages: rows.reverse() };
    }
    if (method === 'POST') {
      const content = text((await readBody()).body, 'הודעה', 1, 2000);
      if (other.blocked) fail(400, 'המשתמש חסום');
      await limit(env, `msg:${me.id}`, 60, 10);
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
      if (!env.DB) fail(500, 'חסר חיבור למסד הנתונים: צריך להוסיף Binding מסוג D1 בשם DB');
      if (!schemaReady) {
        await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
        schemaReady = true;
      }
      const url = new URL(request.url);
      if (url.pathname === '/api/yemot') return await yemotCall(env, request, url);
      return reply(await route(env, request, url));
    } catch (error) {
      if (error instanceof HttpError) return reply({ error: error.message }, error.status);
      console.error(error);
      return reply({ error: 'שגיאה בשרת' }, 500);
    }
  },
};
