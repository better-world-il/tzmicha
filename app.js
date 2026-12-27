// פורום צמיחה: האתר
'use strict';

const CONFIG = window.FORUM_CONFIG;
const API = CONFIG.apiUrl.replace(/\/+$/, '');
const TAGS = ['אתר', 'אפליקציה', 'תוכנה למחשב', 'תוסף', 'אחר'];
const $ = (id) => document.getElementById(id);

const state = { user: null, notifications: 0, messages: 0, banner: '', warnings: [], openReports: 0, openPending: 0 };
const isStaff = () => !!state.user && !!(state.user.isAdmin || state.user.isMod);
let renderId = 0;
let chatTimer = null;
let viewersTimer = 0;
// שם משתמש -> קובץ תמונת הפרופיל שלו
let avatarImages = {};
let avatarColors = {};
const AVATAR_COLORS = ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#009688', '#1b5e20', '#33691e', '#827717', '#e65100', '#ff5722', '#795548', '#607d8b', '#00bcd4', '#ffc107', '#8bc34a', '#9e9e9e', '#ad1457', '#004d40'];

/* ---------- עזרים ---------- */

// בונה אלמנט. טקסט תמיד נכנס כטקסט ולא כ-HTML, כדי שאי אפשר יהיה להזריק קוד.
// כתובות נקיות: .../tzmicha/users ולא .../#/users. בקוד ממשיכים לכתוב '#/users', וכאן מתרגמים
const BASE = new URL(document.baseURI).pathname;
// הדף הנוכחי, למשל 'users' או 'ideas?sort=likes'
const route = () => (location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length).replace(/^index\.html$/, '') : '') + (history.state && history.state.q ? `?${history.state.q}` : '');
const cleanUrl = (hash) => BASE + (hash.slice(2) === 'ideas' ? '' : hash.slice(2));
// בכתובת מופיע רק שם הדף. הסינון והמיון נשמרים בהיסטוריה של הדפדפן
function place(method, hash) {
  const [path, q = ''] = hash.slice(2).split('?');
  history[method]({ q }, '', cleanUrl(`#/${path}`));
}
function navigate(hash) {
  place('pushState', hash);
  window.scrollTo(0, 0);
  setTimeout(render);
}
// קישור ישן עם # או עם ? ממשיך לעבוד, והכתובת מתנקה
const fromOldLink = () => {
  if (location.hash.startsWith('#/')) place('replaceState', location.hash);
  else if (location.search) place('replaceState', `#/${location.pathname.slice(BASE.length)}${location.search}`);
};
fromOldLink();

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'value') el.value = value;
    else if (key === 'href' && String(value).startsWith('#/')) el.setAttribute('href', cleanUrl(value));
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  if (tag === 'select' && attrs && attrs.value !== undefined) el.value = attrs.value;
  return el;
}

const ICONS = {
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 13c1 1 1 2 1 3h6c0-1 0-2 1-3a7 7 0 0 0-4-13z',
  code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
  external: 'M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  rules: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  chat: 'M21 11.5a8.4 8.4 0 0 1-9 8.4L3 21l1.6-4.5A8.4 8.4 0 1 1 21 11.5z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3',
  login: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  reply: 'M9 17l-5-5 5-5M4 12h11a5 5 0 0 1 5 5v2',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

const COLORS = ['#3f51b5', '#009688', '#00acc1', '#e91e63', '#673ab7', '#f4511e', '#7c8b1a', '#8d6e63'];
function avatar(name, small) {
  const sum = [...name].reduce((n, ch) => n + ch.codePointAt(0), 0);
  const image = Object.hasOwn(avatarImages, name) && avatarImages[name];
  return h('span', { class: `avatar${small ? ' small' : ''}`, style: `background:${(Object.hasOwn(avatarColors, name) && avatarColors[name]) || COLORS[sum % COLORS.length]}`, 'aria-hidden': 'true' },
    image ? h('img', { src: `${API}/api/img/${image}`, alt: '' }) : [...name][0].toUpperCase());
}

const userLink = (name) => h('a', { href: `#/user/${encodeURIComponent(name)}` }, name);
const tagBadge = (tag) => h('span', { class: `tag t${Math.max(0, TAGS.indexOf(tag))}` }, tag);
const short = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

const relative = new Intl.RelativeTimeFormat('he', { numeric: 'auto' });
function ago(time) {
  const seconds = Math.round((time - Date.now()) / 1000);
  if (seconds > -60) return 'לפני פחות מדקה';
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  const [unit, size] = units.find(([, s]) => -seconds >= s);
  return relative.format(Math.round(seconds / size), unit);
}

function toast(message) {
  const box = $('toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.hidden = true; }, 4000);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  // מחרוזת נשלחת כמו שהיא (תמונה), וכל דבר אחר כ-JSON
  const raw = typeof body === 'string';
  if (body) headers['Content-Type'] = raw ? 'text/plain' : 'application/json';
  let response;
  try {
    response = await fetch(`${API}/api/${path}`, { method, headers, body: raw ? body : body && JSON.stringify(body) });
  } catch {
    throw new Error('אין חיבור לשרת. בדוק את האינטרנט, או שהסינון חוסם את כתובת השרת');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && token && path !== 'login') { localStorage.removeItem('token'); state.user = null; drawSidebars(); }
    throw new Error(data.error || 'שגיאה בשרת');
  }
  return data;
}

// מריץ פעולה של כפתור או טופס, מונע לחיצה כפולה ומציג שגיאה
async function act(button, fn) {
  if (button) button.disabled = true;
  try { await fn(); } catch (error) { toast(error.message); }
  if (button) button.disabled = false;
}

const heldNotice = () => openDialog('נשלח לבדיקה', h('p', null, 'ההודעה תתפרסם אחרי שמנהל הפורום יאשר אותה. אין צורך לשלוח שוב.'));

function requireLogin() {
  if (state.user) return true;
  toast('צריך להתחבר קודם');
  sessionStorage.setItem('returnTo', `#/${route()}`);
  navigate('#/login');
  return false;
}

// הסיסמה לא יוצאת מהדפדפן: נשלח רק מפתח שנגזר ממנה
async function passwordKey(username, password) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`tzmicha:${username.toLowerCase()}`), iterations: 200000 }, material, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// כתובת של נושא: המספר קובע איזה נושא, והכותרת שאחריו היא כדי שיראו לאן הקישור מוביל
const slug = (title) => String(title || '').replace(/["'׳״]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 80).replace(/^-|-$/g, '');
const topicHref = (id, title) => `#/topic/${id}${slug(title) ? `/${slug(title)}` : ''}`;

/* ---------- סרגלי צד ---------- */

function item(iconName, label, { href, onclick, badge, active, target } = {}) {
  return h(href ? 'a' : 'button', {
    class: `item${active ? ' active' : ''}`, href, onclick, target,
    rel: target ? 'noopener noreferrer' : null, type: href ? null : 'button', 'aria-current': active ? 'page' : null,
  }, iconName.nodeType ? iconName : icon(iconName), h('span', { class: 'label' }, label), badge ? h('span', { class: 'badge' }, badge > 99 ? '99+' : String(badge)) : null);
}

function drawSidebars() {
  const page = route().split(/[/?]/)[0] || 'ideas';
  $('nav').replaceChildren(
    item('bulb', 'רעיונות', { href: '#/ideas', active: page === 'ideas' }),
    item('code', 'פיתוחים שפותחו', { href: '#/dev', active: page === 'dev' }),
    item('external', CONFIG.externalForum.title, { href: CONFIG.externalForum.url, target: '_blank' }),
    item('users', 'צפייה במשתמשים', { href: '#/users', active: page === 'users' }),
    item('rules', 'חוקי הפורום', { href: '#/rules', active: page === 'rules' }),
    ...(isStaff() ? [item('shield', 'ניהול', { href: '#/admin', active: page === 'admin', badge: state.openReports + state.openPending })] : []),
  );
  const name = state.user && state.user.username;
  $('userbar').replaceChildren(...(name ? [
    item(avatar(name, true), name, { href: `#/user/${encodeURIComponent(name)}` }),
    item('search', 'חיפוש', { href: '#/search', active: page === 'search' }),
    item('bell', 'התראות', { onclick: toggleNotifications, badge: state.notifications }),
    item('chat', 'צ\'אטים', { href: '#/chats', badge: state.messages, active: page === 'chats' || page === 'chat' }),
    item('logout', 'יציאה', { onclick: logout }),
  ] : [
    item('login', 'כניסה / הרשמה', { href: '#/login', active: page === 'login' }),
    item('search', 'חיפוש', { href: '#/search', active: page === 'search' }),
  ]));
}

async function refreshMe() {
  const data = await api('me');
  // דף חסימה של סינון יכול לחזור במקום תשובת השרת
  if (!('user' in data)) throw new Error('השרת לא ענה כמצופה');
  state.user = data.user;
  state.notifications = data.unreadNotifications;
  state.messages = data.unreadMessages;
  state.banner = data.banner || '';
  state.warnings = data.warnings || [];
  state.openReports = data.openReports || 0;
  state.openPending = data.openPending || 0;
  drawSidebars();
  drawNotices();
}

// אזהרות מהצוות והודעת המנהל בראש האתר
function drawNotices() {
  $('notices').replaceChildren(
    ...state.warnings.map((w) => h('div', { class: 'box warning', role: 'alert' }, h('b', null, 'אזהרה מצוות הפורום: '), w.reason,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
        await api(`warnings/${w.id}/seen`, { method: 'POST' });
        await refreshMe();
      }) }, 'קראתי והבנתי')))),
    ...(state.banner ? [h('div', { class: 'box banner' }, state.banner)] : []),
  );
}

async function logout() {
  await api('logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem('token');
  Object.assign(state, { user: null, notifications: 0, messages: 0, warnings: [], openReports: 0, openPending: 0 });
  drawSidebars();
  drawNotices();
  navigate('#/ideas');
  render();
}

/* ---------- התראות ---------- */

const NOTE_TEXT = { like: 'עשה לייק לנושא:', reply: 'פרסם תגובה ל:', mention: 'תייג אותך בנושא:', dev: 'פיתח תוכנה לרעיון שאהבת:', approved: 'אישר את ההודעה שלך בנושא:' };

function noteRow(note) {
  return h('a', {
    class: `note${note.isRead ? '' : ' unread'}`, href: topicHref(note.topicId, note.title),
    onclick: () => {
      $('popup').hidden = true;
      if (!note.isRead) api('notifications/read', { method: 'POST', body: { id: note.id } }).then(refreshMe).catch(() => {});
    },
  }, avatar(note.actor), h('div', { class: 'content' },
    h('div', null, h('b', null, note.actor), ` ${NOTE_TEXT[note.type] || ''} `, h('b', null, note.title)),
    h('div', { class: 'hint' }, ago(note.createdAt))), h('span', { class: 'dot' }));
}

async function markAllRead() {
  await api('notifications/read', { method: 'POST', body: {} });
  await refreshMe();
}

async function toggleNotifications(event) {
  const popup = $('popup');
  if (!popup.hidden) { popup.hidden = true; return; }
  const anchor = event.currentTarget.getBoundingClientRect();
  await act(null, async () => {
    const { notifications } = await api('notifications');
    let unreadOnly = false;
    const draw = () => {
      const shown = notifications.filter((n) => !unreadOnly || !n.isRead);
      const tab = (label, value) => h('button', { type: 'button', class: unreadOnly === value ? 'active' : null, onclick: (e) => { e.stopPropagation(); unreadOnly = value; draw(); } }, label);
      popup.replaceChildren(
        h('div', { class: 'tabs' }, tab('הכל', false), tab(`לא נקרא ${notifications.filter((n) => !n.isRead).length}`, true)),
        h('div', { class: 'popup-list' }, shown.length ? shown.map(noteRow) : h('div', { class: 'empty' }, 'אין התראות')),
        h('div', { class: 'popup-actions' },
          h('button', { type: 'button', class: 'btn', onclick: (e) => { e.stopPropagation(); act(e.currentTarget, async () => { await markAllRead(); notifications.forEach((n) => { n.isRead = 1; }); draw(); }); } }, 'סימון הכל כנקרא'),
          h('a', { class: 'btn primary', href: '#/notifications', onclick: () => { popup.hidden = true; } }, 'כל ההתראות')),
      );
    };
    draw();
    popup.hidden = false;
    // ליד הפעמון, בלי לצאת מהמסך
    popup.style.left = `${Math.max(8, Math.min(anchor.left < 380 ? (anchor.width > 150 ? anchor.right : anchor.left) : anchor.left - 180, innerWidth - popup.offsetWidth - 8))}px`;
    popup.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, innerHeight - popup.offsetHeight - 8))}px`;
  });
}

/* ---------- רשימות נושאים ---------- */

async function likeTopic(topic, button, draw) {
  if (!requireLogin()) return;
  await act(button, async () => {
    Object.assign(topic, await api(`topics/${topic.id}/like`, { method: 'POST' }));
    draw();
  });
}

function topicRow(topic) {
  const likeButton = h('button', { type: 'button', title: 'לייק', onclick: (e) => likeTopic(topic, e.currentTarget, drawLike) });
  const drawLike = () => {
    likeButton.className = `stat${topic.liked ? ' liked' : ''}`;
    likeButton.setAttribute('aria-pressed', String(!!topic.liked));
    likeButton.replaceChildren(h('b', null, short(topic.likes)), 'לייקים');
  };
  drawLike();
  const stat = (n, label) => h('div', { class: 'stat' }, h('b', null, short(n)), label);
  return h('article', { class: 'row' },
    avatar(topic.author),
    h('div', { class: 'title' },
      h('h3', null, topic.pinned ? h('span', { class: 'tag pinned' }, 'נעוץ') : null, topic.locked ? h('span', { class: 'tag t4' }, 'נעול') : null,
        tagBadge(topic.tag), topic.developments ? h('span', { class: 'tag done' }, 'פותח') : null,
        h('a', { href: topicHref(topic.id, topic.title) }, topic.title)),
      h('div', { class: 'meta' }, userLink(topic.author), h('span', null, ago(topic.createdAt)), topic.type === 'dev' ? h('span', null, 'פיתוח') : null)),
    likeButton, stat(topic.replies, 'תגובות'), stat(topic.views, 'צפיות'),
    h('div', { class: 'preview' }, topic.lastReplyBy
      ? [h('b', null, `${topic.lastReplyBy}: `), plainText(topic.lastReply)] : 'אין תגובות'));
}

function hashFor(path, params) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return `#/${path}${query ? `?${query}` : ''}`;
}

// רשימת נושאים עם סינון, מיון ודפדוף. path הוא 'ideas', 'dev' או 'search'
async function listView(path, params) {
  const type = { ideas: 'idea', dev: 'dev' }[path] || '';
  const filters = Object.fromEntries(params);
  const page = Number(filters.page) || 0;
  const apply = (changes) => { navigate(hashFor(path, { ...filters, page: '', ...changes })); };
  const [data, site] = await Promise.all([
    api(`topics?${new URLSearchParams({ ...filters, type, sort: filters.sort || (path === 'dev' ? 'new' : 'active') })}`),
    path === 'search' ? null : api('site'),
  ]);

  const select = (label, key, options, fallback = '') => h('label', null, label,
    h('select', { value: filters[key] || fallback, onchange: (e) => apply({ [key]: e.target.value }) },
      options.map(([value, text]) => h('option', { value }, text))));

  const toolbar = h('div', { class: 'toolbar' },
    select('מיון', 'sort', [['active', 'פעילות אחרונה'], ['likes', 'הכי אהובים'], ['new', 'החדשים']], path === 'dev' ? 'new' : 'active'),
    select('סוג', 'tag', [['', 'הכל'], ...TAGS.map((t) => [t, t])]),
    path === 'ideas' ? select('מצב', 'open', [['', 'כל הרעיונות'], ['1', 'עוד לא פותחו']]) : null,
    h('span', { class: 'spacer' }),
    path === 'search' ? null : h('a', { class: 'btn primary', href: `#/new?type=${type}` }, path === 'dev' ? 'פרסום תוכנה' : 'רעיון חדש'));

  const searchForm = path === 'search' ? h('form', { class: 'toolbar', role: 'search', onsubmit: (e) => { e.preventDefault(); apply({ q: e.target.q.value.trim() }); } },
    h('input', { type: 'search', name: 'q', value: filters.q || '', placeholder: 'מה לחפש?', 'aria-label': 'חיפוש', style: 'flex:1' }),
    h('button', { class: 'btn primary' }, 'חפש')) : null;

  return [
    h('h1', null, { ideas: 'רעיונות לתוכנות', dev: 'פיתוחים שפותחו', search: 'חיפוש' }[path]),
    searchForm,
    site ? h('details', { class: 'box rules' }, h('summary', null, 'כללי הפורום'), rulesList(site.rules)) : null,
    toolbar,
    data.topics.length ? data.topics.map(topicRow) : h('div', { class: 'empty' }, path === 'search' ? 'לא נמצאו נושאים' : 'עדיין אין כאן נושאים. אתה יכול להיות הראשון'),
    h('div', { class: 'actions' },
      page > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => apply({ page: String(page - 1 || '') }) }, 'לעמוד הקודם') : null,
      data.more ? h('button', { type: 'button', class: 'btn', onclick: () => apply({ page: String(page + 1) }) }, 'לעמוד הבא') : null),
  ];
}

/* ---------- עמוד נושא ---------- */

async function topicView(id) {
  const seen = `seen:${id}`;
  const data = await api(`topics/${id}${sessionStorage.getItem(seen) ? '' : '?view=1'}`);
  sessionStorage.setItem(seen, '1');
  const { topic, replies, developments, idea } = data;
  // מתקן את הכתובת לפי הנושא שנטען, למשל אחרי שמשנים את המספר ביד
  if (route().split(/[/?]/)[1] === String(id)) {
    history.replaceState(history.state, '', cleanUrl(topicHref(id, topic.title)));
    document.title = `${topic.title} · ${CONFIG.name}`;
  }
  const mine = (author) => state.user && (state.user.username === author || isStaff());
  const canReply = !topic.locked || isStaff();
  const report = (kind, itemId, author) => (state.user && state.user.username !== author
    ? h('button', { type: 'button', class: 'btn link', onclick: () => reportDialog(kind, itemId) }, 'דיווח') : null);
  const flag = (action, on, label) => h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
    await api(`topics/${topic.id}/${action}`, { method: 'POST', body: { on } });
    await render();
  }) }, label);

  const likeButton = h('button', { type: 'button', onclick: (e) => likeTopic(topic, e.currentTarget, drawLike) });
  const drawLike = () => {
    likeButton.className = `btn${topic.liked ? ' liked' : ''}`;
    likeButton.setAttribute('aria-pressed', String(!!topic.liked));
    likeButton.textContent = `${topic.liked ? '♥' : '♡'} לייק · ${topic.likes}`;
  };
  drawLike();
  const dislikeButton = h('button', { type: 'button', title: 'דיסלייק', onclick: (e) => {
    if (!requireLogin()) return;
    act(e.currentTarget, async () => {
      Object.assign(topic, await api(`topics/${topic.id}/dislike`, { method: 'POST' }));
      drawLike(); drawDislike();
    });
  } });
  const drawDislike = () => {
    dislikeButton.className = `btn${topic.disliked ? ' disliked' : ''}`;
    dislikeButton.setAttribute('aria-pressed', String(!!topic.disliked));
    dislikeButton.textContent = `👎 דיסלייק · ${topic.dislikes || 0}`;
  };
  drawDislike();
  // אחרי לייק גם כפתור הדיסלייק מתעדכן
  likeButton.onclick = async (e) => { await likeTopic(topic, e.currentTarget, drawLike); drawDislike(); };

  const remove = (path, question, after) => h('button', {
    type: 'button', class: 'btn link',
    onclick: (e) => { if (confirm(question)) act(e.currentTarget, async () => { await api(path, { method: 'DELETE' }); after(); }); },
  }, 'מחיקה');

  // מי צופה בנושא כעת. מתעדכן כל 20 שניות, ורק כשהחלון פתוח לפניכם
  const viewers = h('div', { class: 'viewers', hidden: true });
  const showViewers = async () => {
    const list = (await api(`topics/${id}/viewers`).catch(() => null))?.viewers;
    if (!list) return;
    viewers.hidden = !list.length;
    viewers.replaceChildren(h('span', { class: 'hint' }, 'צופים בנושא זה כעת'), ...list.map((name) =>
      h('a', { href: `#/user/${encodeURIComponent(name)}`, title: name, 'aria-label': name }, avatar(name, true))));
  };
  clearInterval(viewersTimer);
  showViewers();
  const timer = setInterval(() => {
    if (!viewers.isConnected) return clearInterval(timer);
    if (!document.hidden) showViewers();
  }, 20000);
  viewersTimer = timer;

  const replyBox = h('textarea', { name: 'body', maxlength: 4000, required: true, placeholder: 'כתוב תגובה. אפשר לתייג עם @שם', 'aria-label': 'תגובה' });
  replyBox.value = localStorage.getItem(`reply:${id}`) || '';
  replyBox.addEventListener('input', () => localStorage.setItem(`reply:${id}`, replyBox.value));

  // כתיבת תשובה נפתחת רק בלחיצה על "תגובה" או על חץ התגובה שליד הודעה
  let composer = null;
  const openReply = (author) => {
    if (!requireLogin()) return;
    composer.hidden = false;
    const mention = author && author !== state.user.username ? `@${author} ` : '';
    if (mention && !replyBox.value.includes(mention.trim())) {
      replyBox.value = replyBox.value ? `${replyBox.value.trimEnd()}\n${mention}` : mention;
    }
    replyBox.dispatchEvent(new Event('input', { bubbles: true }));
    replyBox.focus();
    replyBox.setSelectionRange(replyBox.value.length, replyBox.value.length);
  };
  const replyArrow = (author) => canReply && h('button', { type: 'button', class: 'tool reply-arrow', title: 'תגובה', 'aria-label': `תגובה ל${author}`, onclick: () => openReply(author) }, icon('reply'));
  if (state.user && canReply) {
    composer = h('form', { class: 'stack reply-composer', hidden: true, onsubmit: (e) => {
      e.preventDefault();
      act(e.submitter, async () => {
        const sent = await api(`topics/${id}/replies`, { method: 'POST', body: { body: replyBox.value } });
        localStorage.removeItem(`reply:${id}`);
        await render();
        if (sent.pending) heldNotice();
      });
    } }, editor(replyBox), h('div', { class: 'actions' },
      h('button', { class: 'btn primary send-button' }, 'פרסום תגובה'),
      // הטיוטה נשמרת גם אחרי סגירה
      h('button', { type: 'button', class: 'btn', onclick: () => { composer.hidden = true; } }, 'סגירה')));
  }

  const replyLike = (reply) => {
    const button = h('button', { type: 'button', onclick: (e) => {
      if (!requireLogin()) return;
      act(e.currentTarget, async () => {
        Object.assign(reply, await api(`replies/${reply.id}/like`, { method: 'POST' }));
        draw(); drawDown();
      });
    } });
    const draw = () => {
      button.className = `btn link like-small${reply.liked ? ' liked' : ''}`;
      button.setAttribute('aria-pressed', String(!!reply.liked));
      button.textContent = `${reply.liked ? '♥' : '♡'} ${reply.likes || 0}`;
    };
    const downButton = h('button', { type: 'button', title: 'דיסלייק', onclick: (e) => {
      if (!requireLogin()) return;
      act(e.currentTarget, async () => {
        Object.assign(reply, await api(`replies/${reply.id}/dislike`, { method: 'POST' }));
        draw(); drawDown();
      });
    } });
    const drawDown = () => {
      downButton.className = `btn link like-small${reply.disliked ? ' disliked' : ''}`;
      downButton.setAttribute('aria-pressed', String(!!reply.disliked));
      downButton.textContent = `👎 ${reply.dislikes || 0}`;
    };
    draw();
    drawDown();
    return [button, downButton];
  };

  const parts = [
    h('h1', null, topic.pinned ? h('span', { class: 'tag pinned' }, 'נעוץ') : null, topic.locked ? h('span', { class: 'tag t4' }, 'נעול') : null,
      tagBadge(topic.tag), developments.length ? h('span', { class: 'tag done' }, 'פותח') : null, topic.title),
    h('div', { class: 'toolbar' },
      isStaff() ? flag('pin', !topic.pinned, topic.pinned ? 'ביטול נעיצה' : 'נעיצה') : null,
      isStaff() ? flag('lock', !topic.locked, topic.locked ? 'פתיחה לתגובות' : 'נעילה') : null,
      h('span', { class: 'spacer' }),
      canReply ? h('button', { type: 'button', class: 'btn primary', onclick: () => openReply() }, 'תגובה') : h('span', { class: 'hint' }, 'הנושא נעול לתגובות')),
    idea ? h('div', { class: 'box' }, 'פותח לפי הרעיון: ', h('a', { href: topicHref(idea.id, idea.title) }, idea.title)) : null,
    developments.length ? h('div', { class: 'box done' }, h('b', null, 'הרעיון הזה פותח!'), developments.map((d) =>
      h('div', null, h('a', { href: topicHref(d.id, d.title) }, d.title), ' · מאת ', userLink(d.author)))) : null,
    h('article', { class: 'post', 'data-time': topic.createdAt }, avatar(topic.author), h('div', { class: 'content' },
      h('div', { class: 'meta' }, userLink(topic.author), h('span', null, ago(topic.createdAt)), h('span', null, `${topic.views} צפיות`),
        topic.updatedAt > topic.createdAt ? h('span', null, 'נערך') : null),
      richText(topic.body),
      topic.link ? h('p', null, h('a', { class: 'btn primary', href: topic.link, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'לתוכנה'),
        h('span', { class: 'hint', dir: 'ltr', style: 'display:block' }, topic.link)) : null,
      h('div', { class: 'actions' }, replyArrow(topic.author), likeButton, dislikeButton,
        topic.type === 'idea' ? h('a', { class: 'btn', href: `#/new?type=dev&idea=${topic.id}` }, 'פיתחתי את זה') : null,
        state.user && (state.user.username === topic.author || state.user.isAdmin) ? h('a', { class: 'btn link', href: `#/edit/${topic.id}` }, 'עריכה') : null,
        report('topic', topic.id, topic.author),
        mine(topic.author) ? remove(`topics/${topic.id}`, 'למחוק את הנושא?', () => { navigate(topic.type === 'dev' ? '#/dev' : '#/ideas'); }) : null))),
    h('h2', null, `תגובות (${replies.length})`),
    replies.map((r) => h('article', { class: 'post', 'data-time': r.createdAt }, avatar(r.author), h('div', { class: 'content' },
      h('div', { class: 'meta' }, userLink(r.author), h('span', null, ago(r.createdAt)),
        mine(r.author) ? remove(`replies/${r.id}`, 'למחוק את התגובה?', render) : null,
        report('reply', r.id, r.author)),
      richText(r.body),
      h('div', { class: 'actions' }, replyArrow(r.author), replyLike(r))))),
    composer,
  ];
  return [h('div', { class: 'topic-layout' }, h('div', { class: 'topic-posts' }, parts.flat().filter(Boolean)), timeline(viewers))];
}

// סרגל ההתקדמות בצד השיחה: באיזה פוסט אתם, ולחיצה או גרירה קופצות למקום אחר
function timeline(viewers) {
  const posts = () => [...document.querySelectorAll('.topic-posts > article.post')];
  const date = (time) => new Date(Number(time)).toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const jump = (index) => { const list = posts(); if (list.length) list[Math.max(0, Math.min(list.length - 1, index))].scrollIntoView({ block: 'start' }); };
  const count = h('b');
  const when = h('small');
  const marker = h('div', { class: 'tl-marker' }, count, when);
  const track = h('div', { class: 'tl-track' }, marker);
  const first = h('button', { type: 'button', class: 'btn link', onclick: () => jump(0) });
  const last = h('button', { type: 'button', class: 'btn link', onclick: () => jump(Infinity) });
  const box = h('aside', { class: 'timeline', 'aria-label': 'התקדמות בשיחה' }, h('div', { class: 'tl-nav' }, first, track, last), viewers);

  const update = () => {
    if (!box.isConnected) return removeEventListener('scroll', update);
    const list = posts();
    if (!list.length) return;
    let index = list.findLastIndex((p) => p.getBoundingClientRect().top <= innerHeight / 3);
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 0) index = list.length - 1;
    index = Math.max(0, index);
    count.textContent = `פוסט ${index + 1} מתוך ${list.length}`;
    when.textContent = date(list[index].dataset.time);
    first.textContent = `▲ ${ago(Number(list[0].dataset.time))}`;
    last.textContent = `▼ ${ago(Number(list[list.length - 1].dataset.time))}`;
    marker.style.top = `${list.length > 1 ? (index / (list.length - 1)) * (track.clientHeight - marker.offsetHeight) : 0}px`;
  };
  const drag = (e) => {
    const rect = track.getBoundingClientRect();
    jump(Math.round(((e.clientY - rect.top) / rect.height) * (posts().length - 1)));
  };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); drag(e); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) drag(e); });
  addEventListener('scroll', update, { passive: true });
  setTimeout(update);
  return box;
}

/* ---------- כתיבה ועריכה ---------- */

async function editorView(params, editId) {
  if (!requireLogin()) return [];
  const old = editId ? (await api(`topics/${editId}`)).topic : null;
  const type = old ? old.type : params.get('type') === 'dev' ? 'dev' : 'idea';
  const draftKey = `draft:${type}`;
  const draft = old || JSON.parse(localStorage.getItem(draftKey) || '{}');
  const ideas = type === 'dev' && !old ? (await api('topics?type=idea&sort=likes')).topics : [];

  const wanted = params.get('idea');
  if (wanted && ideas.length && !ideas.some((i) => String(i.id) === wanted)) {
    ideas.unshift((await api(`topics/${Number(wanted)}`)).topic);
  }

  const ideaSelect = type === 'dev' && !old ? h('select', { name: 'ideaId', required: true },
    h('option', { value: '' }, 'בחר את הרעיון שפיתחת'),
    ideas.map((i) => h('option', { value: i.id }, `${i.title} (${i.likes} לייקים)`))) : null;
  if (ideaSelect) ideaSelect.value = wanted || draft.ideaId || '';
  const moreIdeas = h('input', { type: 'search', placeholder: 'לא מוצא? חפש רעיון לפי מילה', 'aria-label': 'חיפוש רעיון' });
  moreIdeas.addEventListener('change', () => act(null, async () => {
    const found = (await api(`topics?type=idea&sort=likes&q=${encodeURIComponent(moreIdeas.value)}`)).topics;
    ideaSelect.replaceChildren(h('option', { value: '' }, found.length ? 'בחר מהתוצאות' : 'לא נמצא'),
      ...found.map((i) => h('option', { value: i.id }, `${i.title} (${i.likes} לייקים)`)));
  }));

  const values = (form) => Object.fromEntries(new FormData(form));
  const error = h('div', { class: 'error', role: 'alert' });

  return [
    h('h1', null, old ? 'עריכת נושא' : type === 'dev' ? 'פרסום תוכנה שפיתחתי' : 'רעיון חדש לתוכנה'),
    h('form', {
      class: 'stack',
      oninput: (e) => { if (!old && e.currentTarget.elements.title) localStorage.setItem(draftKey, JSON.stringify(values(e.currentTarget))); },
      onsubmit: async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const button = e.submitter;
        button.disabled = true;
        error.textContent = '';
        try {
          const sent = await api(old ? `topics/${editId}` : 'topics', { method: old ? 'PUT' : 'POST', body: { ...values(form), type } });
          if (!old) localStorage.removeItem(draftKey);
          // נושא חדש שממתין לאישור עוד לא קיים, ולכן חוזרים לרשימה
          navigate(sent.id ? `#/topic/${sent.id}` : type === 'dev' ? '#/dev' : '#/ideas');
          if (sent.pending) heldNotice();
        } catch (failure) {
          error.textContent = failure.message;
          button.disabled = false;
        }
      },
    },
    h('div', { class: 'composer-head' },
      h('select', { name: 'tag', value: draft.tag || TAGS[0], 'aria-label': 'סוג הנושא' }, TAGS.map((t) => h('option', { value: t }, t))),
      h('input', { name: 'title', required: true, minlength: 4, maxlength: 120, value: draft.title || '', placeholder: 'הכניסו את כותרת הנושא כאן...', 'aria-label': 'כותרת' }),
      h('button', { type: 'button', class: 'btn', onclick: (e) => {
        const form = e.currentTarget.form;
        e.currentTarget.textContent = form.classList.toggle('collapsed') ? 'הצגה' : 'הסתרה';
      } }, 'הסתרה'),
      h('button', { type: 'button', class: 'btn', onclick: () => {
        if (!confirm(old ? 'לבטל את השינויים?' : 'לבטל ולמחוק את הטיוטה?')) return;
        if (!old) localStorage.removeItem(draftKey);
        navigate(old ? `#/topic/${editId}` : type === 'dev' ? '#/dev' : '#/ideas');
      } }, 'ביטול'),
      h('button', { class: 'btn primary send-button', onclick: (e) => e.currentTarget.form.classList.remove('collapsed') }, old ? 'שמירה' : 'שליחה')),
    error,
    ideaSelect ? h('label', null, 'הרעיון', ideaSelect, moreIdeas) : null,
    type === 'dev' ? h('label', null, 'קישור לתוכנה', h('input', { name: 'link', type: 'url', dir: 'ltr', required: true, maxlength: 500, placeholder: 'https://', value: draft.link || '' })) : null,
    editor(h('textarea', { name: 'body', required: true, minlength: 10, maxlength: 8000, rows: 14, 'aria-label': 'תוכן',
      placeholder: type === 'dev' ? 'מה פיתחת ואיך משתמשים בזה...' : 'כתבו את תוכן הרעיון כאן...' }, draft.body || ''))),
  ];
}

/* ---------- משתמשים ---------- */

async function usersView() {
  const list = h('div', { class: 'users' });
  const draw = async (search) => {
    const { users } = await api(`users?q=${encodeURIComponent(search)}`);
    list.replaceChildren(...(users.length ? users.map((u) => h('a', { class: 'card', href: `#/user/${encodeURIComponent(u.username)}` },
      avatar(u.username), h('div', null, h('b', null, u.username), u.isAdmin || u.isMod ? h('span', { class: 'hint' }, u.isAdmin ? ' · מנהל' : ' · מנחה') : null,
        h('div', { class: 'hint' }, `${u.ideas} רעיונות · ${u.developments} פיתוחים · ${u.likes} לייקים`))))
      : [h('div', { class: 'empty' }, 'לא נמצאו משתמשים')]));
  };
  await draw('');
  return [h('h1', null, 'משתמשים'),
    h('form', { class: 'toolbar', role: 'search', onsubmit: (e) => { e.preventDefault(); act(e.submitter, () => draw(e.target.q.value.trim())); } },
      h('input', { type: 'search', name: 'q', placeholder: 'חיפוש לפי שם', 'aria-label': 'חיפוש משתמש', style: 'flex:1' }),
      h('button', { class: 'btn' }, 'חפש')),
    list];
}

const loadAvatars = () => api('avatars').then((data) => { avatarImages = data.avatars || {}; avatarColors = data.colors || {}; }).catch(() => {});

// תמונת פרופיל ותמונת נושא שלי. נפתחות אחרי יותר מ-5 לייקים מאחרים, ולמנהל תמיד
function pictureSettings(likes, inDialog, done = () => {}) {
  const allowed = state.user.isAdmin || likes > 5;
  const save = async (path, body) => {
    const { pending } = await api(path, { method: 'POST', body });
    if (pending) toast('התמונה נשלחה לבדיקה ותוצג אחרי אישור מנהל');
    await loadAvatars();
    drawSidebars();
    done();
    await render();
  };
  const pick = (label, path, key) => {
    const picker = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => {
      const file = picker.files[0];
      if (file) act(choose, async () => {
        const { url } = await api('images', { method: 'POST', body: await shrinkImage(file) });
        await save(path, { [key]: url.split('/').pop() });
      });
    } });
    const choose = h('button', { type: 'button', class: 'btn', onclick: () => picker.click() }, label);
    return [picker, choose, h('button', { type: 'button', class: 'btn link', onclick: (e) => act(e.currentTarget, () => save(path, { [key]: '' })) }, 'הסרה')];
  };
  const locked = allowed ? null : h('p', { class: 'hint' }, `העלאת תמונה נפתחת אחרי 6 לייקים מאחרים. כרגע יש לכם ${likes}.`);
  if (!inDialog) return locked || h('div', { class: 'actions' }, pick('החלפת תמונת נושא', 'profile', 'cover'));
  return [
    h('div', { class: 'swatches' }, AVATAR_COLORS.map((color, i) => h('button', { type: 'button', style: `background:${color}`, 'aria-label': `צבע ${i + 1}`,
      'aria-pressed': String(avatarColors[state.user.username] === color), onclick: (e) => act(e.currentTarget, () => save('profile', { color })) }))),
    locked || h('div', { class: 'actions' }, pick('העלאת קובץ / החלפת תמונה', 'avatars', 'name'))];
}

function pictureDialog(likes) {
  const dialog = h('dialog', { class: 'picture-dialog', onclose: () => dialog.remove() });
  const close = () => dialog.close();
  dialog.append(h('h2', null, 'תמונת הפרופיל שלי'), h('p', { class: 'hint' }, 'צבע רקע לאות (מוצג כשאין תמונה):'),
    ...[pictureSettings(likes, true, close)].flat(), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: close }, 'סגירה')));
  document.body.append(dialog);
  dialog.showModal();
}

function aboutSettings(user) {
  const area = h('textarea', { maxlength: 500, rows: 3, placeholder: 'כמה מילים עליכם. בלי פרטים אישיים', 'aria-label': 'אודות' });
  area.value = user.about;
  return h('div', { class: 'box stack-box' }, h('b', null, 'הפרופיל שלי'), area,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: (e) => act(e.currentTarget, async () => {
      await api('profile', { method: 'POST', body: { about: area.value } });
      await render();
    }) }, 'שמירה')),
    pictureSettings(user.likes || 0));
}

const userCards = (names, empty) => (names.length
  ? h('div', { class: 'people' }, names.map((n) => h('a', { class: 'person', href: `#/user/${encodeURIComponent(n)}` }, avatar(n), h('b', null, n))))
  : h('div', { class: 'empty' }, empty));

async function userView(name, params, tab = '') {
  const base = `user/${encodeURIComponent(name)}`;
  const page = Number(params.get('page')) || 0;
  const seen = `seen-user:${name}`;
  const { user } = await api(`users/${encodeURIComponent(name)}${sessionStorage.getItem(seen) ? '' : '?view=1'}`);
  sessionStorage.setItem(seen, '1');
  const own = !!state.user && state.user.username === user.username;
  const go = (n) => { navigate(hashFor(`${base}/topics`, { page: n || '' })); };

  let content;
  if (tab === 'posts') {
    const { posts } = await api(`users/${encodeURIComponent(name)}/posts`);
    content = [h('h2', null, 'פוסטים'), posts.length ? posts.map((p) => h('div', { class: 'box' },
      h('a', { href: topicHref(p.topicId, p.title) }, h('b', null, p.title)), h('div', { class: 'hint' }, ago(p.createdAt)), richText(p.body)))
      : h('div', { class: 'empty' }, 'עדיין אין תגובות')];
  } else if (tab === 'topics') {
    const data = await api(`topics?user=${encodeURIComponent(name)}&sort=new&page=${page}`);
    content = [h('h2', null, 'נושאים'), data.topics.length ? data.topics.map(topicRow) : h('div', { class: 'empty' }, 'עדיין אין נושאים'),
      h('div', { class: 'actions' },
        page > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => go(page - 1) }, 'לעמוד הקודם') : null,
        data.more ? h('button', { type: 'button', class: 'btn', onclick: () => go(page + 1) }, 'לעמוד הבא') : null)];
  } else if (tab === 'followers' || tab === 'following') {
    const { users } = await api(`users/${encodeURIComponent(name)}/${tab}`);
    content = [h('h2', null, tab === 'followers' ? `עוקבים אחרי ${user.username}` : `${user.username} עוקב אחרי`), userCards(users, 'עדיין אין כאן אף אחד')];
  } else {
    const card = (label, value) => h('div', { class: 'fact' }, h('span', null, label), h('b', null, value));
    content = [
      h('div', { class: 'facts' },
        card('מוניטין (לייקים)', short(user.likes)),
        card('צפיות בפרופיל', short(user.views)),
        card('תאריך הצטרפות', new Date(user.createdAt).toLocaleDateString('he-IL')),
        card('נראה לאחרונה', user.lastSeen ? ago(user.lastSeen) : 'לא ידוע')),
      user.about ? h('div', { class: 'box about' }, h('b', null, 'אודות'), h('p', null, user.about)) : null,
      own ? aboutSettings(user) : null,
      own ? googleSettings() : null];
  }

  const side = (key, label, count) => h('a', { href: `#/${base}${key ? `/${key}` : ''}`, class: (tab || '') === key ? 'active' : null },
    h('span', null, label), count === undefined ? null : h('small', null, short(count)));
  return [
    h('div', { class: 'cover', style: user.cover ? `background-image:url('${API}/api/img/${user.cover}')` : null }),
    h('div', { class: 'profile-head' },
      own ? h('button', { type: 'button', class: 'avatar-edit', title: 'שינוי תמונת הפרופיל', 'aria-label': 'שינוי תמונת הפרופיל', onclick: () => pictureDialog(user.likes || 0) },
        avatar(user.username), h('span', { class: 'edit-mark', 'aria-hidden': 'true' }, '✎')) : avatar(user.username),
      h('div', { class: 'who' }, h('h1', null, user.username),
        h('div', { class: 'hint' }, `@${user.username}`,
          user.isAdmin ? h('span', { class: 'tag t2' }, 'מנהל') : user.isMod ? h('span', { class: 'tag t3' }, 'מנחה') : null,
          user.blocked ? h('span', { class: 'tag t4' }, 'חסום') : null)),
      h('div', { class: 'actions' },
        state.user && !own ? h('button', { type: 'button', class: `btn${user.followed ? '' : ' primary'}`, onclick: (e) => act(e.currentTarget, async () => {
          await api(`users/${encodeURIComponent(name)}/follow`, { method: 'POST', body: { on: !user.followed } });
          await render();
        }) }, user.followed ? 'ביטול מעקב' : 'מעקב') : null,
        state.user && !own ? h('a', { class: 'btn', href: `#/chat/${encodeURIComponent(user.username)}` }, 'שליחת הודעה') : null,
        state.user && !own && isStaff() ? h('button', { type: 'button', class: 'btn', onclick: () => manageUser(user) }, 'פעולות ניהול') : null)),
    h('div', { class: 'profile-body' },
      h('nav', { class: 'profile-tabs' }, side('', 'אודות'), side('posts', 'פוסטים', user.replies), side('topics', 'נושאים', user.topics),
        side('followers', 'עוקבים', user.followers), side('following', 'עוקב אחרי', user.following)),
      h('div', { class: 'profile-content' }, content.flat().filter(Boolean))),
  ];
}

/* ---------- התראות וצ'אט ---------- */

async function notificationsView() {
  if (!requireLogin()) return [];
  const { notifications } = await api('notifications');
  return [h('h1', null, 'התראות'),
    h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => { await markAllRead(); await render(); }) }, 'סימון הכל כנקרא'),
    notifications.length ? notifications.map(noteRow) : h('div', { class: 'empty' }, 'אין התראות')];
}

async function chatsView() {
  if (!requireLogin()) return [];
  const { chats } = await api('chats');
  return [h('h1', null, 'צ\'אטים'),
    h('p', { class: 'hint' }, 'להתחלת צ\'אט חדש: ', h('a', { href: '#/users' }, 'בוחרים משתמש'), ' ולוחצים "שליחת הודעה".'),
    chats.length ? chats.map((c) => h('a', { class: `note${c.unread ? ' unread' : ''}`, href: `#/chat/${encodeURIComponent(c.username)}` },
      avatar(c.username), h('div', { class: 'content' }, h('b', null, c.username),
        h('div', { class: 'hint' }, `${c.mine ? 'אתה: ' : ''}${c.body.slice(0, 90)} · ${ago(c.createdAt)}`)),
      h('span', { class: 'dot' }))) : h('div', { class: 'empty' }, 'עדיין אין שיחות')];
}

async function chatView(name) {
  if (!requireLogin()) return [];
  const path = `chats/${encodeURIComponent(name)}`;
  const data = await api(path);
  const box = h('div', { class: 'messages', role: 'log', 'aria-label': 'הודעות' });
  let last = '';
  const draw = ({ messages, waiting = [] }) => {
    const state = `${messages.length ? messages[messages.length - 1].id : 0}:${waiting.length}`;
    if (state === last) return;
    last = state;
    box.replaceChildren(...messages.map((m) => h('div', { class: `bubble${m.mine ? ' mine' : ''}` }, m.body, h('time', null, ago(m.createdAt)),
      m.mine ? null : h('button', { type: 'button', class: 'btn link', onclick: () => reportDialog('message', m.id) }, 'דיווח'))),
    ...waiting.map((m) => h('div', { class: 'bubble mine waiting' }, m.body, h('time', null, 'ממתינה לאישור מנהל'))));
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  };
  draw(data);
  const input = h('textarea', { rows: 1, maxlength: 2000, required: true, placeholder: 'כתוב הודעה', 'aria-label': 'הודעה' });
  const form = h('form', { class: 'send', onsubmit: (e) => {
    e.preventDefault();
    act(form.querySelector('button'), async () => {
      const sent = await api(path, { method: 'POST', body: { body: input.value } });
      input.value = '';
      draw(await api(path));
      if (sent.pending) toast('ההודעה נשלחה לבדיקה ותגיע אחרי אישור מנהל');
    });
  } }, input, h('button', { class: 'btn primary' }, 'שליחה'));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  chatTimer = setInterval(() => { if (!document.hidden) api(path).then(draw).catch(() => {}); }, 8000);
  refreshMe().catch(() => {});
  return [h('h1', null, 'צ\'אט עם ', userLink(data.username)),
    h('p', { class: 'hint' }, 'הודעות פרטיות אינן סודיות: מנהל הפורום יכול לקרוא אותן. בשבוע הראשון אחרי ההרשמה כל הודעה נשלחת רק אחרי אישור.'),
    box, form];
}

/* ---------- כניסה וחוקים ---------- */

// הקוד של גוגל נטען רק כשצריך כפתור
let googleLoading;
function loadGoogle() {
  googleLoading ||= new Promise((resolve, reject) => {
    const script = h('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    script.onload = resolve;
    script.onerror = () => { googleLoading = null; script.remove(); reject(new Error('ההתחברות של גוגל לא נטענה. אולי הסינון חוסם את accounts.google.com')); };
    document.head.append(script);
  });
  return googleLoading;
}

function googleButton(clientId, onCredential) {
  const box = h('div', { class: 'google' });
  loadGoogle().then(() => setTimeout(() => {
    google.accounts.id.initialize({ client_id: clientId, callback: (r) => onCredential(r.credential) });
    google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'he', width: 280 });
  })).catch((failure) => { box.textContent = failure.message; });
  return box;
}

// חלון עם כפתור גוגל לשיוך החשבון למשתמש המחובר
function linkGoogle(clientId) {
  const error = h('div', { class: 'error', role: 'alert' });
  const dialog = openDialog('שיוך חשבון גוגל', h('p', null, 'לוחצים על הכפתור ובוחרים את החשבון. אחר כך אפשר להתחבר לאתר בלחיצה.'),
    googleButton(clientId, async (credential) => {
      try {
        await api('google/link', { method: 'POST', body: { credential } });
        dialog.close();
        toast('חשבון הגוגל שויך. מעכשיו אפשר להתחבר איתו');
        await refreshMe();
        if (route().startsWith('user/')) render();
      } catch (failure) { error.textContent = failure.message; }
    }), error);
}

// השאלה שמופיעה מיד אחרי ההרשמה
function offerGoogle(clientId) {
  const dialog = openDialog('חשבון גוגל', h('p', null, 'האם תרצו לשייך את חשבון הגוגל שלכם? כך תוכלו להתחבר בלחיצה.'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => { dialog.close(); linkGoogle(clientId); } }, 'כן'),
      h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'לא')));
}

function googleSettings() {
  const clientId = state.googleClientId;
  if (!clientId) return null;
  return h('div', { class: 'box' }, h('b', null, 'התחברות עם גוגל'),
    h('p', { class: 'hint' }, state.user.google ? 'חשבון הגוגל שלכם משויך.' : 'לא משויך חשבון גוגל.'),
    state.user.google
      ? h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
        await api('google/unlink', { method: 'POST' });
        await refreshMe();
        render();
      }) }, 'ביטול השיוך')
      : h('button', { type: 'button', class: 'btn primary', onclick: () => linkGoogle(clientId) }, 'הפעלת התחברות עם גוגל'));
}

// אזור אימות הטלפון בטופס ההרשמה: מתקשרים, שומעים קוד ומקלידים אותו כאן
function phoneSection(callTo) {
  const input = h('input', { name: 'phone', type: 'tel', inputmode: 'tel', dir: 'ltr', maxlength: 15, placeholder: 'מספר הטלפון שלכם', 'aria-label': 'טלפון' });
  const code = h('input', { name: 'code', inputmode: 'numeric', dir: 'ltr', maxlength: 4, autocomplete: 'one-time-code', placeholder: 'הקוד ששמעתם', 'aria-label': 'קוד אימות' });
  const element = h('div', { class: 'phone' }, h('b', null, 'טלפון'),
    h('div', { class: 'box done' },
      h('div', null, 'ההרשמה דורשת אימות טלפון, כדי לשמור על אמינות המשתמשים. המספר משמש לאימות בלבד ולא נשמר כפי שהוא.'),
      h('div', null, 'התקשרו מהטלפון שלכם אל:'),
      h('a', { class: 'call', href: `tel:${callTo}`, dir: 'ltr' }, callTo),
      h('div', null, 'המערכת תקריא לכם קוד בן 4 ספרות. כתבו כאן את המספר ואת הקוד.')),
    input, code);
  return { element, values: () => ({ phone: input.value, code: code.value.trim() }) };
}

async function loginView() {
  const { phoneRequired, callTo, googleClientId } = await api('signup').catch(() => ({ phoneRequired: false }));
  const phone = phoneRequired ? phoneSection(callTo) : null;
  const error = h('div', { class: 'error', role: 'alert' });
  let mode = 'login';
  const form = h('form', { class: 'stack narrow', onsubmit: async (e) => {
    e.preventDefault();
    const button = e.submitter;
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    error.textContent = '';
    if (password.length < 6) { error.textContent = 'הסיסמה צריכה לפחות 6 תווים'; return; }
    if (mode === 'register' && password !== form.elements.confirm.value) { error.textContent = 'שתי הסיסמאות לא זהות'; return; }
    if (mode === 'register' && phone && !(phone.values().phone && phone.values().code)) { error.textContent = 'צריך למלא מספר טלפון ואת הקוד ששמעתם בשיחה'; return; }
    button.disabled = true;
    try {
      const body = { username, key: await passwordKey(username, password) };
      if (mode === 'register' && phone) Object.assign(body, phone.values());
      const data = await api(mode, { method: 'POST', body });
      const registered = mode === 'register';
      await enterSite(data);
      if (registered && googleClientId) offerGoogle(googleClientId);
    } catch (failure) {
      error.textContent = failure.message;
      button.disabled = false;
    }
  } });
  const enterSite = async (data) => {
    localStorage.setItem('token', data.token);
    await refreshMe();
    const back = sessionStorage.getItem('returnTo');
    sessionStorage.removeItem('returnTo');
    navigate(back || '#/ideas');
  };
  const google = googleClientId ? h('div', { class: 'stack' }, h('div', { class: 'switch' }, 'או'),
    googleButton(googleClientId, async (credential) => {
      error.textContent = '';
      try {
        await enterSite(await api('google/login', { method: 'POST', body: { credential } }));
      } catch (failure) { error.textContent = failure.message; }
    })) : null;
  const draw = () => {
    const register = mode === 'register';
    const field = (label, hint, attrs) => h('label', null, label, h('input', { required: true, ...attrs }), hint ? h('span', { class: 'hint' }, hint) : null);
    form.replaceChildren(...[
      h('h1', null, register ? 'הרשמה' : 'כניסה'),
      field('שם משתמש', register ? 'שם ייחודי בין 3 ל-16 תווים, בלי רווחים. משתמשים אחרים יכולים לתייג אתכם באמצעות @ ושם המשתמש.' : null,
        { name: 'username', placeholder: 'הכניסו שם משתמש', minlength: register ? 3 : 2, maxlength: register ? 16 : 20, autocomplete: 'username' }),
      field('סיסמה', register ? 'לפחות 6 תווים. אין שחזור סיסמה, אז כדאי לרשום אותה במקום בטוח.' : null,
        { name: 'password', type: 'password', placeholder: 'הכניסו סיסמה', minlength: 6, autocomplete: register ? 'new-password' : 'current-password' }),
      register ? field('אימות סיסמה', null, { name: 'confirm', type: 'password', placeholder: 'אימות סיסמה', autocomplete: 'new-password' }) : null,
      register && phone ? phone.element : null,
      error,
      h('button', { class: 'btn primary' }, register ? 'הרשמו עכשיו' : 'כניסה'),
      register ? null : google,
      h('div', { class: 'switch' }, register ? 'כבר יש לכם חשבון?' : 'אין לכם חשבון?'),
      h('button', { type: 'button', class: 'btn', onclick: () => { mode = register ? 'login' : 'register'; error.textContent = ''; draw(); } },
        register ? 'התחברות' : 'הרשמה'),
    ].filter(Boolean));
  };
  draw();
  return [form];
}

const rulesList = (rules) => h('ol', null, rules.map((rule) => h('li', null, rule)));

async function rulesView() {
  const { rules } = await api('site');
  return [h('h1', null, 'חוקי הפורום'), h('div', { class: 'box' }, rulesList(rules))];
}

/* ---------- ניתוב ---------- */

// כותרות הדפים, כמו בקבצים ש-make-pages.cjs יוצר
const PAGE_TITLES = { "": "בית היוצר - פורום רעיונות לתוכנות", dev: "פיתוחים שפותחו · בית היוצר", rules: "חוקי הפורום · בית היוצר", users: "משתמשים · בית היוצר", login: "כניסה והרשמה · בית היוצר" };

async function render() {
  const current = ++renderId;
  clearInterval(chatTimer);
  clearInterval(viewersTimer);
  $('popup').hidden = true;
  document.title = PAGE_TITLES[route().split(/[/?]/)[0]] || CONFIG.name;
  drawSidebars();
  const view = $('view');
  if (!API) {
    view.replaceChildren(h('div', { class: 'box' }, h('b', null, 'האתר עוד לא מחובר לשרת. '), 'צריך להדביק את כתובת ה-Worker בקובץ config.js.'));
    return;
  }
  const [rawPath, query] = route().split('?');
  const params = new URLSearchParams(query);
  try {
    const [page = 'ideas', arg = ''] = rawPath.split('/').map(decodeURIComponent);
    const views = {
      '': () => listView('ideas', params),
      ideas: () => listView('ideas', params),
      dev: () => listView('dev', params),
      search: () => listView('search', params),
      topic: () => topicView(Number(arg)),
      new: () => editorView(params),
      edit: () => editorView(params, Number(arg)),
      users: usersView,
      user: () => userView(arg, params, rawPath.split('/')[2]),
      notifications: notificationsView,
      chats: chatsView,
      chat: () => chatView(arg),
      login: loginView,
      rules: rulesView,
      admin: () => adminView(arg, params),
    };
    const content = await (views[page] || views.ideas)();
    // אם בינתיים עברו לעמוד אחר, מתעלמים
    if (current !== renderId) return;
    view.replaceChildren(...content.flat().filter(Boolean));
  } catch (error) {
    if (current === renderId) view.replaceChildren(h('div', { class: 'box error' }, error.message));
  }
}

$('forum-name').textContent = CONFIG.name;
$('forum-slogan').textContent = CONFIG.slogan;
document.title = CONFIG.name;

document.addEventListener('click', (e) => {
  const popup = $('popup');
  if (!popup.hidden && !popup.contains(e.target) && !$('userbar').contains(e.target)) popup.hidden = true;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('popup').hidden = true; });
window.addEventListener('hashchange', () => { fromOldLink(); window.scrollTo(0, 0); render(); });
// כפתורי אחורה וקדימה של הדפדפן
window.addEventListener('popstate', () => { if (!location.hash) render(); });
// לחיצה על קישור פנימי מחליפה דף בלי לטעון את האתר מחדש
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target) return;
  if (a.origin !== location.origin || !a.pathname.startsWith(BASE) || /\.\w+$/.test(a.pathname)) return;
  e.preventDefault();
  navigate(a.hash.startsWith('#/') ? a.hash : `#/${a.pathname.slice(BASE.length)}${a.search}`);
});
setInterval(() => { if (API && state.user && !document.hidden) refreshMe().catch(() => {}); }, 60000);

const LOAD_MS = 30000;

// מנסה שוב ושוב עד חצי דקה לפני שמודיעים על תקלה, כדי שמחשב או אינטרנט איטיים לא יקבלו שגיאה מיד
async function loadSite() {
  const end = Date.now() + LOAD_MS;
  for (;;) {
    try {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), end - Date.now()));
      const [site] = await Promise.race([Promise.all([api('site'), refreshMe()]), timeout]);
      if (!site.rules) throw new Error('אין כללים');
      return site;
    } catch (error) {
      if (Date.now() + 2000 >= end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

// מחכה שהתמונות ייטענו. תמונה שנכשלה או נחסמה נחשבת גמורה, וגם אחרי חצי דקה ממשיכים, כדי שהאתר לא ייתקע
function imagesReady() {
  const loaded = [...document.images].map((img) => img.complete || new Promise((done) => {
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
  }));
  return Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, LOAD_MS))]);
}

// דף הכניסה נשאר עד שהשרת עונה, ולא רק קובצי האתר. קודם הכללים, ואחריהם ההסכמה
async function connect() {
  const status = $('entry-status');
  const next = $('entry-next');
  const agree = $('entry-agree');
  const enter = $('entry-ok');
  const close = () => { localStorage.setItem('agreed', '1'); $('entry').hidden = true; };
  const spinner = $('entry-spinner');
  const title = $('entry-title');
  // הכללים מוצגים רק בפעם הראשונה. מי שכבר אישר רואה רק מסך טעינה קצר
  const known = !!localStorage.getItem('agreed');
  spinner.hidden = false;
  title.hidden = true;
  next.hidden = true;
  let site = {};
  let rules = [];
  status.textContent = 'טוען...';
  const images = imagesReady();
  const avatars = API ? loadAvatars() : null;
  try {
    if (API) {
      site = await loadSite();
      rules = site.rules;
      state.googleClientId = site.googleClientId;
    }
  } catch {
    spinner.hidden = true;
    status.textContent = `האתר לא נטען. בדקו את החיבור לאינטרנט ונסו שוב. בנטפרי צריך לבקש לפתוח גם את הכתובת ${new URL(API).host}`;
    next.textContent = 'ניסיון נוסף';
    next.hidden = false;
    next.onclick = connect;
    return;
  }
  // האתר לא נחשף לפני שהתמונות שלו נטענו
  await images;
  await avatars;
  render();
  const remember = () => api('agree', { method: 'POST' }).catch(() => {});
  if (known || site.agreed || state.user) {
    close();
    if (!site.agreed) remember();
    return;
  }
  spinner.hidden = true;
  title.hidden = false;
  status.textContent = '';
  next.textContent = 'הבא';
  next.hidden = false;
  $('entry-rules').replaceChildren(rulesList(rules));
  next.disabled = false;
  next.onclick = () => { $('entry-step1').hidden = true; $('entry-step2').hidden = false; };
  agree.onclick = () => { agree.setAttribute('aria-pressed', 'true'); enter.disabled = false; };
  enter.onclick = () => { close(); remember(); };
}

window.addEventListener('DOMContentLoaded', () => {
  drawSidebars();
  connect();
});
