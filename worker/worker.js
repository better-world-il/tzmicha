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
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS warnings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, by_id INTEGER NOT NULL,
    reason TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS warnings_user ON warnings (user_id, seen)`,
  `CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, kind TEXT NOT NULL,
    target_id INTEGER NOT NULL, topic_id INTEGER NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open', handled_by INTEGER, handled_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS reports_open ON reports (status, kind, target_id)`,
  `CREATE TABLE IF NOT EXISTS images (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL UNIQUE,
    sha TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
];

// עמודות שנוספו אחרי ההתקנה הראשונה. כשמשנים את מבנה המסד, מעלים את המספר.
const SCHEMA_VERSION = 3;
const MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN is_mod INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN blocked_until INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE users ADD COLUMN block_reason TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE topics ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE topics ADD COLUMN locked INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE topics ADD COLUMN deleted_at INTEGER',
  'ALTER TABLE topics ADD COLUMN deleted_by INTEGER',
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
  const row = await one(env, 'SELECT COUNT(*) AS n FROM rate WHERE k = ? AND created_at > ?', key, now - minutes * 60000);
  if (row.n >= max) fail(429, 'יותר מדי פעולות. נסה שוב בעוד כמה דקות');
  await run(env, 'INSERT INTO rate (k, created_at) VALUES (?, ?)', key, now);
  if (Math.random() < 0.01) await run(env, 'DELETE FROM rate WHERE created_at < ?', now - 86400000);
}

const publicUser = (u) => u && ({ username: u.username, isAdmin: !!u.is_admin, isMod: !!u.is_mod });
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
  await run(env, "INSERT OR REPLACE INTO settings (k, v) VALUES ('schema', ?)", String(SCHEMA_VERSION));
}
const bearer = (request) => (request.headers.get('Authorization') || '').replace(/^Bearer /, '');

async function currentUser(env, request) {
  const token = bearer(request);
  if (!token) return null;
  const user = await one(env, `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`, await sha256(token), Date.now());
  return user && !isBlocked(user) ? user : null;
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

const TOPIC_COLUMNS = `t.id, t.type, t.title, t.tag, t.link, t.idea_id AS ideaId, t.pinned, t.locked, t.created_at AS createdAt, t.updated_at AS updatedAt,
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
  // נושאים נעוצים בראש הרשימות, לא בחיפוש ולא בדף של משתמש
  const pinned = !search && !params.get('user') ? 't.pinned DESC, ' : '';
  const rows = await all(env, `SELECT ${TOPIC_COLUMNS},
      (SELECT substr(r.body, 1, 120) FROM replies r WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReply,
      (SELECT ru.username FROM replies r JOIN users ru ON ru.id = r.user_id WHERE r.topic_id = t.id AND r.deleted = 0 ORDER BY r.id DESC LIMIT 1) AS lastReplyBy
    FROM topics t JOIN users u ON u.id = t.user_id WHERE ${where.join(' AND ')} ORDER BY ${pinned}${order}, t.id DESC LIMIT ? OFFSET ?`,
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
  await checkWords(env, title, content);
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
  if (topic.locked && !isStaff(me)) fail(403, 'הנושא נעול לתגובות');
  const content = text(body.body, 'תגובה', 1, 4000);
  await checkWords(env, content);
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

/* ---------- ניהול ---------- */

const REPORT_REASONS = ['ספאם או פרסומת', 'תוכן לא ראוי', 'פגיעה באדם', 'פרטים אישיים', 'תוכנה או קישור מזיקים', 'אחר'];
const BLOCK_DAYS = [0, 1, 3, 7, 30]; // 0 = ללא הגבלת זמן
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RULES = [
  'כותבים בשפה נקייה ומכבדת.',
  'כל רעיון בנושא נפרד, עם כותרת ברורה.',
  'לפני שפותחים רעיון, מחפשים אם הוא כבר קיים. אם כן, עושים לו לייק.',
  'מפרסמים רק תוכנה שפיתחתם או שיש לכם רשות לפרסם.',
  'אסור לפרסם תוכנה מזיקה, או כזו שאוספת מידע בלי ידיעת המשתמש.',
  'לא מפרסמים פרטים אישיים, שלכם או של אחרים.',
  'מנהל הפורום רשאי למחוק תוכן ולחסום משתמשים.',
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

async function addReport(env, body, me) {
  const kind = body.kind === 'reply' ? 'reply' : 'topic';
  const target = kind === 'reply'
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

const openReportCount = async (env) =>
  (await one(env, "SELECT COUNT(*) AS n FROM (SELECT DISTINCT kind, target_id FROM reports WHERE status = 'open')")).n;

async function adminStats(env, url) {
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
    counts: { ...counts, reports: await openReportCount(env) },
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

const listReports = async (env) => ({
  reports: await all(env, `SELECT r.kind, r.target_id AS targetId, r.topic_id AS topicId, r.reason, r.details, r.created_at AS createdAt,
      u.username AS reporter, t.title,
      CASE r.kind WHEN 'topic' THEN substr(t.body, 1, 400) ELSE substr(rp.body, 1, 400) END AS excerpt,
      CASE r.kind WHEN 'topic' THEN ta.username ELSE ra.username END AS author,
      CASE r.kind WHEN 'topic' THEN t.deleted ELSE (rp.deleted OR t.deleted) END AS deleted
    FROM reports r JOIN users u ON u.id = r.reporter_id JOIN topics t ON t.id = r.topic_id JOIN users ta ON ta.id = t.user_id
      LEFT JOIN replies rp ON r.kind = 'reply' AND rp.id = r.target_id LEFT JOIN users ra ON ra.id = rp.user_id
    WHERE r.status = 'open' ORDER BY r.id LIMIT 300`),
});

async function handleReport(env, body, me) {
  const kind = body.kind === 'reply' ? 'reply' : 'topic';
  const id = Number(body.id) || 0;
  if (body.action !== 'delete' && body.action !== 'dismiss') fail(400, 'פעולה לא מוכרת');
  if (body.action === 'delete') {
    if (kind === 'topic') {
      if (await one(env, 'SELECT 1 AS x FROM topics WHERE id = ? AND deleted = 0', id)) await removeTopic(env, id, me);
    } else await removeReply(env, id, me);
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

// התמונות נשמרות במאגר פרטי ב-GitHub, והשרת מגיש אותן. כך תמונה שנמחקה לא נשארת גלויה בהיסטוריה.
const imagesOn = (env) => !!(env.GITHUB_TOKEN && env.IMAGES_REPO);
const IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
const IMAGE_NAME = /^[a-f0-9]{24}\.(jpg|png|gif|webp)$/;
const MAX_IMAGE_CHARS = 1500000; // בערך 1.1MB אחרי פענוח base64

const github = (env, name, init = {}) => fetch(`https://api.github.com/repos/${env.IMAGES_REPO}/contents/${name}`, {
  ...init,
  headers: {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'tzmicha-forum',
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...init.headers,
  },
});

// מזהה את הסוג לפי תחילת הקובץ, ולא לפי מה שהדפדפן הצהיר
function imageExtension(data) {
  let head;
  try { head = atob(data.slice(0, 16)); } catch { return null; }
  if (head.startsWith('\xFF\xD8\xFF')) return 'jpg';
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
  return null;
}

async function uploadImage(env, request, me, origin) {
  if (!imagesOn(env)) fail(503, 'העלאת תמונות עוד לא הופעלה');
  await limit(env, `image:${me.id}`, 20, 60);
  await limit(env, `image-day:${me.id}`, 60, 1440);
  const data = await request.text();
  if (data.length > MAX_IMAGE_CHARS) fail(413, 'התמונה גדולה מדי');
  const extension = imageExtension(data);
  if (!extension || /[^A-Za-z0-9+/=]/.test(data)) fail(400, 'אפשר להעלות רק תמונות');
  const name = `${[...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')}.${extension}`;
  let response;
  // שתי שמירות באותו רגע מתנגשות ב-GitHub, ולכן מנסים שוב
  for (let attempt = 0; attempt < 3; attempt++) {
    response = await github(env, name, { method: 'PUT', body: `{"message":"image","content":"${data}"}` });
    if (response.status !== 409) break;
  }
  if (!response.ok) {
    console.error('github upload', response.status);
    fail(502, [401, 403, 404].includes(response.status) ? 'מפתח הגישה ל-GitHub לא תקין או בלי הרשאה למאגר התמונות' : 'שמירת התמונה נכשלה. נסו שוב');
  }
  const saved = await response.json();
  await run(env, 'INSERT INTO images (user_id, name, sha, size, created_at) VALUES (?, ?, ?, ?, ?)',
    me.id, name, saved.content.sha, saved.content.size || Math.floor(data.length * 0.75), Date.now());
  return { url: `${origin}/api/img/${name}` };
}

async function serveImage(env, name) {
  if (!IMAGE_NAME.test(name) || !imagesOn(env) || !(await one(env, 'SELECT 1 AS x FROM images WHERE name = ?', name))) fail(404, 'התמונה לא נמצאה');
  const response = await github(env, name, { headers: { Accept: 'application/vnd.github.raw+json' } });
  if (!response.ok) fail(response.status === 404 ? 404 : 502, 'התמונה לא זמינה כרגע');
  return new Response(response.body, { headers: {
    'Content-Type': IMAGE_TYPES[name.split('.')[1]], 'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'cross-origin',
  } });
}

async function deleteImage(env, name, me) {
  const image = await one(env, 'SELECT user_id, sha FROM images WHERE name = ?', name);
  if (!image) fail(404, 'התמונה לא נמצאה');
  if (image.user_id !== me.id && !isStaff(me)) fail(403, 'אפשר למחוק רק תמונה שלך');
  if (!imagesOn(env)) fail(503, 'העלאת תמונות לא פעילה');
  const response = await github(env, name, { method: 'DELETE', body: JSON.stringify({ message: 'delete image', sha: image.sha }) });
  if (!response.ok && response.status !== 404) fail(502, 'המחיקה נכשלה. נסו שוב');
  await run(env, 'DELETE FROM images WHERE name = ?', name);
  return { ok: true };
}

async function adminImages(env, url) {
  const page = Math.max(0, parseInt(url.searchParams.get('page'), 10) || 0);
  const rows = await all(env, `SELECT i.name, i.size, i.created_at AS createdAt, u.username
    FROM images i JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT 25 OFFSET ?`, page * 24);
  return { configured: imagesOn(env), images: rows.slice(0, 24).map((r) => ({ ...r, url: `${url.origin}/api/img/${r.name}` })), more: rows.length > 24 };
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

  if (method === 'GET' && section === 'signup') return { phoneRequired: phoneRequired(env), callTo: phoneRequired(env) ? env.VERIFY_PHONE : null };

  if (method === 'POST' && section === 'login') {
    const { username, key } = authInput(await readBody());
    await limit(env, `login:${await sha256(ip + username.toLowerCase())}`, 10, 15);
    const user = await one(env, 'SELECT * FROM users WHERE username = ?', username);
    if (!user || (await sha256(user.salt + key)) !== user.pass_hash) fail(401, 'שם משתמש או סיסמה שגויים');
    if (isBlocked(user)) fail(403, blockMessage(user));
    return startSession(env, user);
  }

  if (method === 'POST' && section === 'logout') {
    const token = bearer(request);
    if (token) await run(env, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(token));
    return { ok: true };
  }

  if (method === 'GET' && section === 'me') {
    const banner = await getSetting(env, 'banner', '');
    if (!me) return { user: null, unreadNotifications: 0, unreadMessages: 0, banner, warnings: [], openReports: 0 };
    const row = await one(env, `SELECT
      (SELECT COUNT(*) FROM notifications n JOIN topics t ON t.id = n.topic_id WHERE n.user_id = ? AND n.is_read = 0 AND t.deleted = 0) AS n,
      (SELECT COUNT(*) FROM messages WHERE to_id = ? AND is_read = 0) AS m`, me.id, me.id);
    return {
      user: publicUser(me), unreadNotifications: row.n, unreadMessages: row.m, banner, images: imagesOn(env),
      warnings: await all(env, 'SELECT id, reason, created_at AS createdAt FROM warnings WHERE user_id = ? AND seen = 0 ORDER BY id LIMIT 10', me.id),
      openReports: isStaff(me) ? await openReportCount(env) : 0,
    };
  }

  if (method === 'POST' && section === 'images') {
    needUser();
    return uploadImage(env, request, me, url.origin);
  }
  if (method === 'DELETE' && section === 'img') {
    needUser();
    return deleteImage(env, arg || '', me);
  }

  if (method === 'GET' && section === 'site') return { rules: await getSetting(env, 'rules', DEFAULT_RULES) };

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
    if (method === 'GET' && arg === 'stats') return adminStats(env, url);
    if (method === 'GET' && arg === 'users') return adminUsers(env, url);
    if (method === 'GET' && arg === 'reports') return listReports(env);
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
      if (method === 'POST') { needUser(); return createTopic(env, await readBody(), me); }
    }
    if (method === 'GET' && !sub) return getTopic(env, id, me, url.searchParams.get('view') === '1');
    needUser();
    if (method === 'POST' && sub === 'like') return toggleLike(env, id, me);
    if (method === 'POST' && sub === 'replies') return addReply(env, id, await readBody(), me);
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
      const body = await readBody();
      const title = text(body.title, 'כותרת', 4, 120);
      const content = text(body.body, 'תוכן', 10, 8000);
      await checkWords(env, title, content);
      await run(env, 'UPDATE topics SET title = ?, body = ?, tag = ?, link = ?, updated_at = ? WHERE id = ?',
        title, content,
        TAGS.includes(body.tag) ? body.tag : topic.tag, topic.type === 'dev' ? link(body.link) : '', Date.now(), id);
      return { id };
    }
    if (method === 'DELETE' && !sub) {
      const topic = await findTopic(env, id);
      if (topic.user_id !== me.id && !isStaff(me)) fail(403, 'אפשר למחוק רק נושא שלך');
      await removeTopic(env, id, me);
      return { ok: true };
    }
  }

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
      return { user: { username: u.username, createdAt: u.created_at, isAdmin: !!u.is_admin, isMod: !!u.is_mod, blocked: isBlocked(u) } };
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
      return { username: other.username, messages: rows.reverse() };
    }
    if (method === 'POST') {
      const content = text((await readBody()).body, 'הודעה', 1, 2000);
      if (isBlocked(other)) fail(400, 'המשתמש חסום');
      await checkWords(env, content);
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
        await prepareDatabase(env);
        schemaReady = true;
      }
      const url = new URL(request.url);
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
