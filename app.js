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
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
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
  bookmark: 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
  monitor: 'M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4',
  windows: 'M3 5.5l8-1.2V11H3zM13 4l8-1.2V11h-8zM3 13h8v6.7L3 18.5zM13 13h8v8.2L13 20z',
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
    if (response.status === 503 && data.closed) showClosed(data);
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

/* ---------- מה שנשמר בדפדפן ---------- */

const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// מצב לילה וגודל האותיות
const FONT_SCALES = [0.9, 1, 1.15, 1.3, 1.45];
const fontStep = () => { const step = Number(localStorage.getItem('fontStep') ?? 1); return FONT_SCALES[step] ? step : 1; };
function applyLook() {
  document.documentElement.classList.toggle('dark', localStorage.getItem('dark') === '1');
  document.documentElement.style.fontSize = `${15 * FONT_SCALES[fontStep()]}px`;
}
applyLook();

function displayTools() {
  const size = (change, label, text) => h('button', { type: 'button', class: 'item mini', title: label, 'aria-label': label, onclick: () => {
    localStorage.setItem('fontStep', String(fontStep() + change));
    applyLook();
    draw();
  } }, text);
  const smaller = size(-1, 'הקטנת האותיות', 'א−');
  const bigger = size(1, 'הגדלת האותיות', 'א+');
  const night = h('button', { type: 'button', class: 'item mini', onclick: () => {
    localStorage.setItem('dark', localStorage.getItem('dark') === '1' ? '0' : '1');
    applyLook();
    draw();
  } });
  const draw = () => {
    const dark = localStorage.getItem('dark') === '1';
    smaller.disabled = fontStep() === 0;
    bigger.disabled = fontStep() === FONT_SCALES.length - 1;
    night.textContent = dark ? '☀ מצב יום' : '☾ מצב לילה';
    night.setAttribute('aria-pressed', String(dark));
  };
  draw();
  return h('div', { class: 'display-tools', role: 'group', 'aria-label': 'תצוגה' }, smaller, bigger, night);
}

// משתמשים שבחרתם להסתיר. ההודעות שלהם מקופלות, רק בדפדפן הזה
const isHidden = (name) => stored('hiddenUsers', []).includes(name) && !(state.user && state.user.username === name);
function toggleHidden(name) {
  const list = stored('hiddenUsers', []);
  keep('hiddenUsers', list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);
}
function folded(author, text, element) {
  if (!isHidden(author)) return element;
  const box = h(element.tagName.toLowerCase(), {
    class: element.classList.contains('post') ? 'post folded' : 'folded', id: element.getAttribute('id'), 'data-time': element.getAttribute('data-time'),
  }, h('span', null, text), h('button', { type: 'button', class: 'btn link', onclick: () => box.replaceWith(element) }, 'הצגה'));
  return box;
}

// "חדש": פעילות מאז הפעם האחרונה שפתחתם את הנושא, ואם לא פתחתם אותו אז מאז הביקור הקודם באתר
const VISIT_GAP = 30 * 60000;
function touchVisit() {
  const now = Date.now();
  const visit = stored('visit', null) || { since: now, last: now };
  // אחרי חצי שעה בלי פעילות זה ביקור חדש
  if (now - visit.last > VISIT_GAP) visit.since = visit.last;
  visit.last = now;
  keep('visit', visit);
}
const seenSince = (id) => stored('seenTopics', {})[id] ?? stored('visit', null)?.since ?? Date.now();
function markSeen(id, time) {
  const seen = stored('seenTopics', {});
  seen[id] = Math.max(time, seen[id] || 0);
  const ids = Object.keys(seen);
  if (ids.length > 600) ids.sort((a, b) => seen[a] - seen[b]).slice(0, ids.length - 500).forEach((old) => delete seen[old]);
  keep('seenTopics', seen);
}
const newBadge = () => h('span', { class: 'tag new' }, 'חדש');
// נשמר כל עוד נשארים בנושא, כדי שהסימון לא ייעלם אחרי לייק או תגובה
let freshTopic = null;

/* ---------- סגור בשבת ובחג ---------- */

let reopenTimer = 0;
// info ריק = האתר פתוח
function showClosed(info) {
  clearTimeout(reopenTimer);
  const old = $('closed');
  if (old) old.remove();
  for (const part of document.querySelectorAll('body > .layout, body > #entry, body > #popup')) part.inert = !!info;
  document.documentElement.classList.toggle('site-closed', !!info);
  if (!info) return;
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  const title = `האתר סגור ${info.reason === 'שבת' ? 'בשבת' : info.reason === 'חג' ? 'בחג' : 'בשבת ובחג'}`;
  const opens = info.opensAt ? new Date(info.opensAt).toLocaleString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  document.body.append(h('div', { id: 'closed', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'entry-card' },
      h('img', { src: 'logo-full.png', alt: CONFIG.name, width: 140, height: 154 }),
      h('h1', null, title),
      opens ? h('p', null, 'הפתיחה: ', h('b', null, opens)) : null,
      h('p', { class: 'hint' }, 'הדף ייפתח מעצמו כשהאתר יחזור לפעול.'))));
  const wait = info.opensAt - Date.now();
  if (wait > 0 && wait < 60000) reopenTimer = setTimeout(checkStatus, wait + 2000);
}

async function checkStatus() {
  if (!API) return;
  // שרת ישן בלי הנתיב הזה, או תקלה רגעית: לא משנים כלום
  const status = await api('status').catch(() => null);
  if (status && typeof status.closed === 'boolean') showClosed(status.closed ? status : null);
}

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
    item('grid', 'קטלוג תוכנות', { href: '#/catalog', active: page === 'catalog' }),
    item('external', CONFIG.externalForum.title, { href: CONFIG.externalForum.url, target: '_blank' }),
    item('users', 'צפייה במשתמשים', { href: '#/users', active: page === 'users' }),
    item('trophy', 'טבלת מובילים', { href: '#/leaders', active: page === 'leaders' }),
    item('rules', 'חוקי הפורום', { href: '#/rules', active: page === 'rules' }),
    ...(isStaff() ? [item('shield', 'ניהול', { href: '#/admin', active: page === 'admin', badge: state.openReports + state.openPending })] : []),
  );
  const name = state.user && state.user.username;
  $('userbar').replaceChildren(...(name ? [
    item(avatar(name, true), name, { href: `#/user/${encodeURIComponent(name)}` }),
    item('search', 'חיפוש', { href: '#/search', active: page === 'search' }),
    item('bookmark', 'האזור שלי', { href: '#/my', active: page === 'my' }),
    item('bell', 'התראות', { onclick: toggleNotifications, badge: state.notifications }),
    item('chat', 'צ\'אטים', { href: '#/chats', badge: state.messages, active: page === 'chats' || page === 'chat' }),
    item('logout', 'יציאה', { onclick: logout }),
  ] : [
    item('login', 'כניסה / הרשמה', { href: '#/login', active: page === 'login' }),
    item('search', 'חיפוש', { href: '#/search', active: page === 'search' }),
  ]), displayTools());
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

const NOTE_TEXT = { like: 'עשה לייק לנושא:', reply: 'פרסם תגובה ל:', mention: 'תייג אותך בנושא:', dev: 'פיתח תוכנה לרעיון שאהבת:', approved: 'אישר את ההודעה שלך בנושא:',
  claim: 'עובדים על הרעיון שלך:', solved: 'סימנו את התגובה שלך כתשובה שעזרה בנושא:' };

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
        topic.lastActivity > seenSince(topic.id) ? newBadge() : null,
        tagBadge(topic.tag), topic.developments ? h('span', { class: 'tag done' }, 'הושק') : null,
        topic.claims > 0 && !topic.developments ? h('span', { class: 'tag working' }, 'בפיתוח') : null,
        h('a', { href: topicHref(topic.id, topic.title) }, topic.title)),
      h('div', { class: 'meta' }, userLink(topic.author), h('span', null, ago(topic.createdAt)), topic.type === 'dev' ? h('span', null, 'פיתוח') : null)),
    likeButton, stat(topic.replies, 'תגובות'), stat(topic.views, 'צפיות'),
    h('div', { class: 'preview' }, topic.lastReplyBy
      ? isHidden(topic.lastReplyBy) ? 'תגובה מוסתרת' : [h('b', null, `${topic.lastReplyBy}: `), plainText(topic.lastReply)] : 'אין תגובות'));
}

// שורה ברשימות. נושא של משתמש מוסתר מקופל
const listRow = (topic) => folded(topic.author, `נושא של ${topic.author} מוסתר`, topicRow(topic));

// שורת מונה, קיצורי דרך ורעיון השבוע בראש דף הרעיונות
function ideaExtras(highlights, waiting) {
  const stats = highlights && highlights.stats;
  const week = highlights && highlights.weekIdea;
  return [
    h('div', { class: 'quick' },
      stats ? h('span', { class: 'hint' }, `${stats.ideas} רעיונות · ${stats.developments} פיתוחים · ${stats.members} חברים`) : null,
      h('span', { class: 'spacer' }),
      h('a', { class: `btn link${waiting ? ' active' : ''}`, href: waiting ? '#/ideas' : '#/ideas?waiting=1', 'aria-current': waiting ? 'true' : null }, 'מחכים לגואל'),
      h('button', { type: 'button', class: 'btn link', onclick: (e) => act(e.currentTarget, async () => {
        const found = await api('random');
        if (found.id) navigate(topicHref(found.id, found.title));
        else toast('עדיין אין רעיונות');
      }) }, 'רעיון אקראי'),
      h('a', { class: 'btn link', href: '#/leaders' }, 'טבלת מובילים')),
    week && !isHidden(week.author) ? h('div', { class: 'box week' }, h('b', null, '💡 רעיון השבוע: '),
      h('a', { href: topicHref(week.id, week.title) }, week.title),
      h('span', { class: 'hint' }, `${week.author ? ` · ${week.author}` : ''} · ${week.likes || 0} לייקים`)) : null,
    waiting ? h('p', { class: 'hint' }, 'רעיונות מלפני יותר משבועיים שעוד לא פותחו, ואף אחד עדיין לא עובד עליהם.') : null,
  ];
}

const pager = (page, more, go) => h('div', { class: 'actions' },
  page > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => go(page - 1) }, 'לעמוד הקודם') : null,
  more ? h('button', { type: 'button', class: 'btn', onclick: () => go(page + 1) }, 'לעמוד הבא') : null);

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
  const [data, site, highlights] = await Promise.all([
    api(`topics?${new URLSearchParams({ ...filters, type, sort: filters.sort || (path === 'dev' ? 'new' : 'active') })}`),
    path === 'search' ? null : api('site'),
    path === 'ideas' && !page ? api('highlights').catch(() => null) : null,
  ]);

  const select = (label, key, options, fallback = '') => h('label', null, label,
    h('select', { value: filters[key] || fallback, onchange: (e) => apply({ [key]: e.target.value }) },
      options.map(([value, text]) => h('option', { value }, text))));

  const toolbar = h('div', { class: 'toolbar' },
    select('מיון', 'sort', [['active', 'פעילות אחרונה'], ['hot', 'חם עכשיו'], ['likes', 'הכי אהובים'], ['new', 'החדשים']], path === 'dev' ? 'new' : 'active'),
    select('סוג', 'tag', [['', 'הכל'], ...TAGS.map((t) => [t, t])]),
    path === 'ideas' ? select('מצב', 'open', [['', 'כל הרעיונות'], ['1', 'עוד לא הושקו'], ['working', 'בפיתוח'], ['done', 'הושקו']]) : null,
    h('span', { class: 'spacer' }),
    path === 'search' ? null : h('a', { class: 'btn primary', href: `#/new?type=${type}` }, path === 'dev' ? 'פרסום תוכנה' : 'רעיון חדש'));

  const searchForm = path === 'search' ? h('form', { class: 'toolbar', role: 'search', onsubmit: (e) => { e.preventDefault(); apply({ q: e.target.q.value.trim() }); } },
    h('input', { type: 'search', name: 'q', value: filters.q || '', placeholder: 'מה לחפש?', 'aria-label': 'חיפוש', style: 'flex:1' }),
    h('button', { class: 'btn primary' }, 'חפש')) : null;

  return [
    h('h1', null, { ideas: 'רעיונות לתוכנות', dev: 'פיתוחים שפותחו', search: 'חיפוש' }[path]),
    searchForm,
    site ? h('details', { class: 'box rules' }, h('summary', null, 'כללי הפורום'), rulesList(site.rules)) : null,
    path === 'ideas' ? ideaExtras(highlights, filters.waiting === '1') : null,
    toolbar,
    data.topics.length ? data.topics.map(listRow) : h('div', { class: 'empty' }, path === 'search' ? 'לא נמצאו נושאים'
      : filters.waiting ? 'אין כרגע רעיונות שמחכים' : 'עדיין אין כאן נושאים. אתה יכול להיות הראשון'),
    pager(page, data.more, (n) => apply({ page: String(n || '') })),
  ];
}

/* ---------- האזור שלי ומובילים ---------- */

const MY_TABS = [
  ['mine', 'הנושאים שלי', 'עדיין לא פתחתם נושאים'],
  ['saved', 'שמורים', 'עדיין לא שמרתם נושאים. כפתור "שמירה" נמצא בראש כל נושא'],
  ['followed', 'במעקב', 'עדיין אין נושאים במעקב. כפתור "מעקב" נמצא בראש כל נושא'],
  ['apps', 'החיבורים שלי', 'אין כרגע מכשירים מחוברים'],
];

async function myView(tab, params) {
  if (!requireLogin()) return [];
  const [name, , empty] = MY_TABS.find(([key]) => key === tab) || MY_TABS[0];
  const page = Number(params.get('page')) || 0;
  const href = (key) => (key === 'mine' ? '#/my' : `#/my/${key}`);
  const head = [
    h('h1', null, 'האזור שלי'),
    h('nav', { class: 'admin-tabs' }, MY_TABS.map(([key, label]) => h('a', { href: href(key), class: key === name ? 'active' : null }, label))),
  ];
  if (name === 'apps') return [...head, ...await devicesView(empty)];
  const data = await api(`topics?${name}=1&sort=${name === 'mine' ? 'new' : 'active'}&page=${page}`);
  return [
    ...head,
    data.topics.length ? data.topics.map(listRow) : h('div', { class: 'empty' }, empty),
    pager(page, data.more, (n) => { navigate(hashFor(href(name).slice(2), { page: n || '' })); }),
  ];
}

async function leadersView() {
  const { leaders = [] } = await api('leaders');
  return [
    h('h1', null, 'טבלת מובילים'),
    h('p', { class: 'hint' }, 'ב-30 הימים האחרונים. פיתוח שווה 5 נקודות, רעיון 2 ולייק 1.'),
    leaders.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['מקום', 'שם', 'רעיונות', 'פיתוחים', 'לייקים', 'נקודות'].map((t) => h('th', null, t)))),
      h('tbody', null, leaders.map((u, i) => h('tr', null, h('td', null, String(i + 1)), h('td', null, userLink(u.username)),
        h('td', null, String(u.ideas)), h('td', null, String(u.developments)), h('td', null, String(u.likes)), h('td', null, h('b', null, String(u.points))))))))
      : h('div', { class: 'empty' }, 'עדיין אין כאן נתונים'),
  ];
}

/* ---------- עמוד נושא ---------- */

// כפתור שמדליקים ומכבים, והמצב נשמר בשרת
function toggleButton(topic, action, flag, label, after) {
  const button = h('button', { type: 'button', onclick: (e) => {
    if (!requireLogin()) return;
    act(e.currentTarget, async () => {
      Object.assign(topic, await api(`topics/${topic.id}/${action}`, { method: 'POST' }));
      draw();
      if (after) after();
    });
  } });
  const draw = () => {
    button.className = `btn${topic[flag] ? ' liked' : ''}`;
    button.setAttribute('aria-pressed', String(!!topic[flag]));
    button.textContent = label();
  };
  draw();
  return button;
}

async function copyLink(topic) {
  const url = location.origin + cleanUrl(topicHref(topic.id, topic.title));
  try {
    await navigator.clipboard.writeText(url);
    toast('הקישור הועתק');
  } catch {
    prompt('העתיקו את הקישור', url);
  }
}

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

  if (!freshTopic || freshTopic.id !== id) freshTopic = { id, since: seenSince(id) };
  markSeen(id, Math.max(topic.lastActivity || 0, topic.createdAt, ...replies.map((r) => r.createdAt)));
  const isFresh = (post) => post.createdAt > freshTopic.since && post.author !== state.user?.username;

  // "בפיתוח": מישהו עובד על הרעיון ועוד אין פיתוח
  const working = h('span', { class: 'tag working' }, 'בפיתוח');
  const claimers = h('div', { class: 'claimers' });
  // שלב הרעיון: מחפש מפתח, בפיתוח, הושק
  const stages = h('ol', { class: 'stages', 'aria-label': 'שלב הרעיון' });
  const drawClaims = () => {
    const at = developments.length ? 2 : topic.claims > 0 ? 1 : 0;
    stages.replaceChildren(...['מחפש מפתח', 'בפיתוח', 'הושק'].map((name, i) =>
      h('li', { class: i < at ? 'past' : i === at ? 'now' : null, 'aria-current': i === at ? 'step' : null }, name)));
    working.hidden = !(topic.claims > 0 && !developments.length);
    const names = topic.claimers || [];
    claimers.hidden = !names.length;
    claimers.replaceChildren(h('span', { class: 'hint' }, 'עובדים על זה:'),
      ...names.map((name) => h('a', { href: `#/user/${encodeURIComponent(name)}` }, avatar(name, true), name)));
  };
  topic.claimers = data.claimers || topic.claimers || [];
  drawClaims();
  const ideaBox = topic.type === 'idea' ? h('div', { class: 'box idea-box' },
    h('div', { class: 'actions' },
      topic.needs === undefined ? null : toggleButton(topic, 'need', 'needed', () => `${topic.needed ? '✓ ' : ''}גם אני צריך · ${topic.needs || 0}`),
      topic.claims === undefined || topic.locked ? null : toggleButton(topic, 'claim', 'claimed', () => (topic.claimed ? '✓ אני על זה' : 'אני על זה'), drawClaims),
      h('a', { class: 'btn', href: `#/new?type=dev&idea=${topic.id}` }, 'פיתחתי את זה')),
    claimers) : null;

  // התשובה שעזרה: מסומנת בתגובה עצמה ומוצגת גם למעלה
  const canSolve = topic.solvedReply !== undefined && !!state.user && (state.user.username === topic.author || isStaff());
  const solved = replies.find((r) => r.id === topic.solvedReply);
  const solvedBox = solved ? folded(solved.author, `התשובה שעזרה נכתבה על ידי ${solved.author}, והיא מוסתרת`, h('div', { class: 'box done solved-top' },
    h('div', { class: 'meta' }, h('b', null, '✓ התשובה שעזרה'), userLink(solved.author),
      h('button', { type: 'button', class: 'btn link', onclick: () => $(`reply-${solved.id}`)?.scrollIntoView({ block: 'center' }) }, 'מעבר לתגובה')),
    richText(solved.body))) : null;
  const solveButton = (reply) => (canSolve ? h('button', { type: 'button', class: 'btn link', onclick: (e) => act(e.currentTarget, async () => {
    await api(`topics/${topic.id}/solve`, { method: 'POST', body: { replyId: reply.id === topic.solvedReply ? null : reply.id } });
    await render();
  }) }, reply.id === topic.solvedReply ? 'ביטול הסימון' : '✓ זו התשובה שעזרה') : null);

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

  // בנושא של תוכנה: בעל התוכנה מפרסם עדכוני גרסה, והאחרים מדווחים על תקלות
  const isDev = topic.type === 'dev';
  const isOwner = !!state.user && state.user.username === topic.author;
  const special = isOwner ? ['update', 'עדכון גרסה'] : ['bug', 'דיווח תקלה'];
  const kindSelect = isDev && state.user ? h('select', { name: 'kind', class: 'kind-select', 'aria-label': 'סוג ההודעה' },
    h('option', { value: '' }, 'תגובה רגילה'), h('option', { value: special[0] }, special[1])) : null;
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
        const sent = await api(`topics/${id}/replies`, { method: 'POST', body: { body: replyBox.value, kind: kindSelect?.value || '' } });
        localStorage.removeItem(`reply:${id}`);
        await render();
        if (sent.pending) heldNotice();
      });
    } }, kindSelect, editor(replyBox), h('div', { class: 'actions' },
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

  const jump = (replyId) => $(`reply-${replyId}`)?.scrollIntoView({ block: 'center' });
  const logLine = (r) => h('button', { type: 'button', class: 'btn link log-line', onclick: () => jump(r.id) },
    `${new Date(r.createdAt).toLocaleDateString('he-IL')} · ${plainText(r.body).slice(0, 80)}`);
  const shown = (kind) => replies.filter((r) => r.kind === kind && !isHidden(r.author)).reverse();
  const updates = shown('update');
  const bugs = shown('bug');
  const devBox = isDev ? h('div', { class: 'box dev-log' },
    h('div', { class: 'actions' }, h('b', null, 'מה חדש'), h('span', { class: 'spacer' }),
      state.user && canReply ? h('button', { type: 'button', class: 'btn', onclick: () => { openReply(); kindSelect.value = special[0]; } },
        isOwner ? 'פרסום עדכון גרסה' : 'דיווח על תקלה') : null),
    updates.length ? updates.slice(0, 5).map(logLine) : h('span', { class: 'hint' }, 'עדיין לא פורסמו עדכוני גרסה.'),
    bugs.length ? [h('b', null, `תקלות פתוחות (${bugs.length})`), ...bugs.map(logLine)] : null) : null;
  // תג לתגובה מסוג מיוחד, וכפתור "תוקנה" לבעל התוכנה ולצוות
  const KINDS = { update: ['t0', 'עדכון גרסה'], bug: ['t1', 'תקלה'], fixed: ['done', 'תקלה שתוקנה'] };
  const kindTag = (r) => (KINDS[r.kind] ? h('span', { class: `tag ${KINDS[r.kind][0]}` }, KINDS[r.kind][1]) : null);
  const fixButton = (r) => ((r.kind === 'bug' || r.kind === 'fixed') && state.user && (isOwner || isStaff())
    ? h('button', { type: 'button', class: 'btn link', onclick: (e) => act(e.currentTarget, async () => {
      await api(`replies/${r.id}/fixed`, { method: 'POST' });
      await render();
    }) }, r.kind === 'bug' ? '✓ תוקנה' : 'עדיין לא תוקנה') : null);

  const parts = [
    h('h1', null, topic.pinned ? h('span', { class: 'tag pinned' }, 'נעוץ') : null, topic.locked ? h('span', { class: 'tag t4' }, 'נעול') : null,
      tagBadge(topic.tag), developments.length ? h('span', { class: 'tag done' }, 'הושק') : null, working, topic.title),
    h('div', { class: 'toolbar topic-toolbar' },
      isStaff() ? flag('pin', !topic.pinned, topic.pinned ? 'ביטול נעיצה' : 'נעיצה') : null,
      isStaff() ? flag('lock', !topic.locked, topic.locked ? 'פתיחה לתגובות' : 'נעילה') : null,
      topic.followed === undefined ? null : toggleButton(topic, 'follow', 'followed', () => (topic.followed ? '✓ במעקב' : 'מעקב')),
      topic.saved === undefined ? null : toggleButton(topic, 'save', 'saved', () => (topic.saved ? '★ נשמר' : '☆ שמירה')),
      h('button', { type: 'button', class: 'btn', onclick: () => copyLink(topic) }, 'העתקת קישור'),
      h('span', { class: 'spacer' }),
      canReply ? h('button', { type: 'button', class: 'btn primary', onclick: () => openReply() }, 'תגובה') : h('span', { class: 'hint' }, 'הנושא נעול לתגובות')),
    idea ? h('div', { class: 'box' }, 'פותח לפי הרעיון: ', h('a', { href: topicHref(idea.id, idea.title) }, idea.title)) : null,
    developments.length ? h('div', { class: 'box done' }, h('b', null, 'הרעיון הזה פותח!'), developments.map((d) =>
      h('div', null, h('a', { href: topicHref(d.id, d.title) }, d.title), ' · מאת ', userLink(d.author)))) : null,
    folded(topic.author, `הנושא נכתב על ידי ${topic.author}, וההודעה מוסתרת`, h('article', { class: 'post', 'data-time': topic.createdAt }, avatar(topic.author), h('div', { class: 'content' },
      h('div', { class: 'meta' }, userLink(topic.author), h('span', null, ago(topic.createdAt)), h('span', null, `${topic.views} צפיות`),
        topic.updatedAt > topic.createdAt ? h('span', null, 'נערך') : null),
      richText(topic.body),
      topic.link ? h('p', null, h('a', { class: 'btn primary', href: topic.link, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'לתוכנה'),
        h('span', { class: 'hint', dir: 'ltr', style: 'display:block' }, topic.link)) : null,
      h('div', { class: 'actions' }, replyArrow(topic.author), likeButton, dislikeButton,
        state.user && (state.user.username === topic.author || state.user.isAdmin) ? h('a', { class: 'btn link', href: `#/edit/${topic.id}` }, 'עריכה') : null,
        report('topic', topic.id, topic.author),
        mine(topic.author) ? remove(`topics/${topic.id}`, 'למחוק את הנושא?', () => { navigate(topic.type === 'dev' ? '#/dev' : '#/ideas'); }) : null)))),
    topic.type === 'idea' ? stages : null,
    ideaBox,
    devBox,
    solvedBox,
    h('h2', null, `תגובות (${replies.length})`),
    replies.map((r) => folded(r.author, `תגובה של ${r.author} מוסתרת`, h('article', { class: `post${r.id === topic.solvedReply ? ' solved' : ''}`, id: `reply-${r.id}`, 'data-time': r.createdAt }, avatar(r.author), h('div', { class: 'content' },
      h('div', { class: 'meta' }, userLink(r.author), h('span', null, ago(r.createdAt)),
        isFresh(r) ? newBadge() : null,
        kindTag(r),
        r.id === topic.solvedReply ? h('span', { class: 'tag done' }, '✓ התשובה שעזרה') : null,
        mine(r.author) ? remove(`replies/${r.id}`, 'למחוק את התגובה?', render) : null,
        report('reply', r.id, r.author)),
      richText(r.body),
      h('div', { class: 'actions' }, fixButton(r), solveButton(r), replyArrow(r.author), replyLike(r)))))),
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

const DEV_TEMPLATE = ['**מה התוכנה עושה:**', '', '**למי היא מתאימה:**', '', '**איך מתחילים:**', '', '**מה עוד מתוכנן:**', ''].join('\n');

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

  // בזמן כתיבת כותרת של רעיון חדש מוצגים רעיונות דומים שכבר קיימים
  const similar = !old && type === 'idea' ? h('div', { class: 'box similar', hidden: true, 'aria-live': 'polite' }) : null;
  let similarTimer = 0;
  let typed = '';
  const findSimilar = (value) => {
    if (!similar) return;
    typed = value.trim();
    clearTimeout(similarTimer);
    if (typed.length < 4) { similar.hidden = true; return; }
    const asked = typed;
    similarTimer = setTimeout(async () => {
      const found = (await api(`similar?q=${encodeURIComponent(asked)}`).catch(() => null))?.topics || [];
      if (asked !== typed) return;
      similar.hidden = !found.length;
      similar.replaceChildren(h('b', null, 'אולי הרעיון כבר הוצע?'), h('ul', null, found.map((t) => h('li', null,
        h('a', { href: topicHref(t.id, t.title), target: '_blank' }, t.title), h('span', { class: 'hint' }, ` · ${t.likes || 0} לייקים`)))));
    }, 400);
  };
  findSimilar(draft.title || '');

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
      h('input', { name: 'title', required: true, minlength: 4, maxlength: 120, value: draft.title || '', placeholder: 'הכניסו את כותרת הנושא כאן...', 'aria-label': 'כותרת', oninput: (e) => findSimilar(e.target.value) }),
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
    similar,
    error,
    ideaSelect ? h('label', null, 'הרעיון', ideaSelect, moreIdeas) : null,
    type === 'dev' ? h('label', null, 'קישור לתוכנה', h('input', { name: 'link', type: 'url', dir: 'ltr', required: true, maxlength: 500, placeholder: 'https://', value: draft.link || '' })) : null,
    type === 'dev' && !old ? h('button', { type: 'button', class: 'btn template-button', onclick: (e) => {
      const area = e.currentTarget.form.elements.body;
      if (area.value.includes(DEV_TEMPLATE.split('\n')[0])) return;
      area.value = area.value ? `${area.value.trimEnd()}\n\n${DEV_TEMPLATE}` : DEV_TEMPLATE;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      area.focus();
    } }, 'הוספת תבנית מוכנה') : null,
    editor(h('textarea', { name: 'body', required: true, minlength: 10, maxlength: 8000, rows: 14, 'aria-label': 'תוכן',
      placeholder: type === 'dev' ? 'מה פיתחת ואיך משתמשים בזה...' : 'כתבו את תוכן הרעיון כאן...' }, draft.body || ''))),
  ];
}

/* ---------- קטלוג תוכנות ---------- */

// התמונה הראשונה שהועלתה לפורום מתוך הנושא. תמונות מאתרים אחרים לא מוצגות
const firstImage = (body) => [...String(body || '').matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g)]
  .map((match) => match[1]).find((url) => url.startsWith(`${API}/api/img/`));

async function catalogView(params) {
  const page = Number(params.get('page')) || 0;
  const filters = { tag: params.get('tag') || '', sort: params.get('sort') || 'new' };
  const go = (next) => navigate(hashFor('catalog', { ...filters, page: '', ...next }));
  const data = await api(`topics?${new URLSearchParams({ ...filters, type: 'dev', catalog: '1', page })}`);
  const select = (label, name, options) => {
    const element = h('select', { 'aria-label': label, onchange: () => go({ [name]: element.value }) },
      options.map(([value, text]) => h('option', { value }, text)));
    element.value = filters[name];
    return element;
  };
  const card = (t) => {
    const image = firstImage(t.body);
    const href = topicHref(t.id, t.title);
    return h('article', { class: 'app-card' },
      h('a', { class: 'shot', href, 'aria-label': t.title }, image ? h('img', { src: image, alt: '', loading: 'lazy' })
        : h('span', null, [...t.title.trim()][0])),
      h('div', { class: 'info' },
        h('h3', null, h('a', { href }, t.title)),
        h('div', { class: 'meta' }, tagBadge(t.tag), userLink(t.author), h('span', null, `${t.likes} לייקים`)),
        h('p', null, plainText(String(t.body || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')).slice(0, 140))),
      h('div', { class: 'actions' },
        t.link ? h('a', { class: 'btn primary', href: t.link, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'לתוכנה') : null,
        h('a', { class: 'btn', href }, 'לפרטים')));
  };
  const visible = data.topics.filter((t) => !isHidden(t.author));
  return [
    h('h1', null, 'קטלוג תוכנות'),
    h('div', { class: 'toolbar' },
      select('סוג', 'tag', [['', 'כל הסוגים'], ...TAGS.map((t) => [t, t])]),
      select('מיון', 'sort', [['new', 'החדשות'], ['likes', 'הכי אהובות'], ['active', 'פעילות אחרונה']]),
      h('span', { class: 'spacer' }),
      h('a', { class: 'btn primary', href: '#/new?type=dev' }, 'פרסום תוכנה')),
    visible.length ? h('div', { class: 'catalog' }, visible.map(card)) : h('div', { class: 'empty' }, 'עדיין אין כאן תוכנות'),
    pager(page, data.more, (n) => go({ page: n || '' })),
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
  const skills = h('input', { maxlength: 200, value: user.skills || '', placeholder: 'כישורים, מופרדים בפסיק. למשל: עיצוב, אנדרואיד, אקסל', 'aria-label': 'כישורים' });
  return h('div', { class: 'box stack-box' }, h('b', null, 'הפרופיל שלי'), area, skills,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: (e) => act(e.currentTarget, async () => {
      await api('profile', { method: 'POST', body: { about: area.value, skills: skills.value } });
      await render();
    }) }, 'שמירה')),
    pictureSettings(user.likes || 0));
}

const BADGE_HINTS = {
  'ממציא': '3 רעיונות ומעלה', 'מגשים': 'פיתוח אחד ומעלה', 'בודק זהב': '10 תגובות ומעלה',
  'ממציא ראשון': 'רעיון שלו פותח', 'שנה בבית היוצר': 'חשבון בן שנה',
};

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
      user.skills ? h('div', { class: 'box skills' }, h('b', null, 'כישורים'),
        h('div', null, user.skills.split(', ').map((skill) => h('span', { class: 'tag t0' }, skill)))) : null,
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
          user.blocked ? h('span', { class: 'tag t4' }, 'חסום') : null),
        user.badges?.length ? h('div', { class: 'medals' }, user.badges.map((b) => h('span', { class: 'tag medal', title: BADGE_HINTS[b] }, b))) : null,
        !own && isHidden(user.username) ? h('div', { class: 'hint' }, 'ההודעות של המשתמש הזה מוסתרות אצלכם, בדפדפן הזה בלבד.') : null),
      h('div', { class: 'actions' },
        state.user && !own ? h('button', { type: 'button', class: `btn${user.followed ? '' : ' primary'}`, onclick: (e) => act(e.currentTarget, async () => {
          await api(`users/${encodeURIComponent(name)}/follow`, { method: 'POST', body: { on: !user.followed } });
          await render();
        }) }, user.followed ? 'ביטול מעקב' : 'מעקב') : null,
        state.user && !own ? h('a', { class: 'btn', href: `#/chat/${encodeURIComponent(user.username)}` }, 'שליחת הודעה') : null,
        state.user && !own && isStaff() ? h('button', { type: 'button', class: 'btn', onclick: () => manageUser(user) }, 'פעולות ניהול') : null,
        own ? null : h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
          toggleHidden(user.username);
          await render();
        }) }, isHidden(user.username) ? 'ביטול ההסתרה' : 'הסתרת ההודעות'))),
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

/* ---------- אפליקציות ומכשירים מחוברים ---------- */

const PLATFORMS = { win32: 'Windows', windows: 'Windows', darwin: 'macOS', macos: 'macOS', linux: 'Linux', android: 'Android' };
const platformName = (platform) => PLATFORMS[String(platform).toLowerCase()] || platform;

async function devicesView(empty) {
  const { devices } = await api('app/devices');
  // אחרי ניתוק של המכשיר שבו אתם נמצאים, יוצאים גם מהאתר
  const after = (current) => (current ? logout() : render());

  const rename = (device) => {
    const dialog = openDialog('שינוי שם המכשיר', dialogForm(
      [h('label', null, 'שם המכשיר', h('input', { name: 'name', required: true, maxlength: 60, value: device.name }))],
      'שמירה', async ({ name }) => {
        await api(`app/devices/${device.id}`, { method: 'PUT', body: { name } });
        dialog.close();
        await render();
      }));
  };

  const card = (device) => {
    const platform = platformName(device.platform);
    const fact = (label, value, ltr) => (value ? [h('dt', null, label), h('dd', null, ltr ? h('bdi', { dir: 'ltr' }, value) : value)] : []);
    return h('article', { class: 'box device' },
      icon(platform === 'Windows' ? 'windows' : 'monitor'),
      h('div', { class: 'content' },
        h('h3', null, 'בית היוצר', device.current ? h('span', { class: 'tag done' }, 'המכשיר הזה') : null),
        h('div', null, h('bdi', null, device.name), platform ? ` (${platform})` : ''),
        h('dl', null,
          fact('מזהה מכשיר', device.deviceId, true),
          fact('גרסה', device.version, true),
          fact('חובר', ago(device.createdAt)),
          fact('פעילות אחרונה', ago(device.lastSeen)),
          fact('כתובת IP', device.ip, true),
          fact('התראות', 'מגיעות למחשב כל עוד היישום פועל')),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn', onclick: () => rename(device) }, 'שינוי שם'),
          h('button', { type: 'button', class: 'btn', onclick: (e) => {
            if (!confirm(`לנתק את "${device.name}"? המכשיר ייצא מהחשבון מיד.`)) return;
            act(e.currentTarget, async () => {
              await api(`app/devices/${device.id}`, { method: 'DELETE' });
              await after(device.current);
            });
          } }, 'ניתוק'))));
  };

  return [
    h('h2', null, 'אפליקציות ומכשירים מחוברים'),
    h('p', { class: 'hint' }, 'המכשירים שבהם אפליקציית הפורום מחוברת לחשבון. ניתוק מכשיר מוציא אותו מהחשבון מיד.'),
    ...(devices.length ? [
      ...devices.map(card),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: (e) => {
        if (!confirm('לנתק את כל המכשירים? כל אחד מהם ייצא מהחשבון מיד.')) return;
        act(e.currentTarget, async () => {
          await api('app/devices', { method: 'DELETE' });
          await after(devices.some((d) => d.current));
        });
      } }, 'ניתוק כל המכשירים')),
    ] : [h('div', { class: 'empty' }, empty)]),
  ];
}

/* ---------- אישור חיבור של אפליקציה ---------- */

// כתובת החזרה קבועה כאן, ולעולם לא נלקחת מהכתובת של הדף
const APP_CALLBACK = 'beithayotzer://auth';
const APP_ACCESS = ['לקרוא ולפרסם נושאים ותגובות בשמכם', 'לקרוא ולשלוח הודעות פרטיות', 'לקבל את ההתראות שלכם',
  'לסמן לייקים, לעקוב ולשמור', 'לשנות את הפרופיל שלכם'];

function appAuthorizeView(params) {
  const title = h('h1', null, 'חיבור אפליקציה לחשבון');
  // לא בתוך מסגרת של אתר אחר, כדי שאי אפשר יהיה להסתיר את הכפתור ולגרום ללחוץ עליו
  if (window.top !== window.self) return [title, h('div', { class: 'box warning' }, 'אי אפשר לאשר חיבור מתוך אתר אחר. פתחו את הדף ישירות.')];
  if (!requireLogin()) return [];

  const page = h('div', { class: 'app-connect' });
  const show = (...parts) => page.replaceChildren(title, ...parts.flat().filter(Boolean));
  const cancelled = () => show(h('div', { class: 'box' }, 'החיבור בוטל. לא אושר שום דבר, ואפשר לסגור את הדף.'));

  // כלום לא מאושר בלי לחיצה על הכפתור
  const ask = (device, approve) => show(
    h('div', { class: 'box' },
      h('p', null, 'המכשיר: ', h('b', null, h('bdi', null, device))),
      h('p', null, 'החשבון: ', h('b', null, state.user.username)),
      h('b', null, 'מה היישום יוכל לעשות:'),
      h('ul', null, [...APP_ACCESS, ...(isStaff() ? ['לבצע פעולות ניהול, כי אתם בצוות הפורום'] : [])].map((line) => h('li', null, line))),
      h('p', { class: 'hint' }, 'אפשר לנתק את המכשיר בכל רגע, בלשונית "החיבורים שלי" שב"האזור שלי".')),
    h('div', { class: 'box warning', role: 'alert' }, h('b', null, 'שימו לב: '),
      'אשרו רק אם התחלתם את ההתחברות בעצמכם, עכשיו, במכשיר שלכם. אם קיבלתם קישור או קוד מאדם אחר, לחצו "ביטול".'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: (e) => act(e.currentTarget, approve) }, 'אישור וחיבור'),
      h('button', { type: 'button', class: 'btn', onclick: cancelled }, 'ביטול')));

  const challenge = params.get('challenge');
  if (challenge !== null) {
    const device = (params.get('device') || '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !device) {
      show(h('div', { class: 'box error' }, 'בקשת החיבור לא תקינה. התחילו שוב מהיישום.'));
    } else {
      ask(device, async () => {
        const { code } = await api('app/authorize', { method: 'POST', body: { challenge, device } });
        const back = `${APP_CALLBACK}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(params.get('state') || '')}`;
        show(h('div', { class: 'box done' }, h('b', null, 'חוזרים ליישום'),
          h('p', null, 'אם היישום לא נפתח מעצמו, לחצו על הכפתור. האישור תקף ל-5 דקות.'),
          h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: back }, 'פתיחת היישום'))));
        location.href = back;
      });
    }
    return [page];
  }

  // חיבור ממכשיר אחר: מקלידים כאן את הקוד שמוצג ביישום
  const input = h('input', { name: 'userCode', required: true, maxlength: 12, dir: 'ltr', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  show(h('p', null, 'מקלידים כאן את הקוד בן 8 התווים שמוצג ביישום.'),
    h('div', { class: 'box warning' }, 'אל תקלידו קוד ששלח לכם אדם אחר. מי שקיבל אישור נכנס לחשבון שלכם.'),
    h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      act(e.submitter, async () => {
        const userCode = input.value.trim();
        const { device } = await api('app/device/check', { method: 'POST', body: { userCode } });
        ask(device, async () => {
          await api('app/authorize', { method: 'POST', body: { userCode } });
          show(h('div', { class: 'box done' }, h('b', null, 'המכשיר חובר'), h('p', null, 'אפשר לחזור ליישום. הוא ייכנס לחשבון בעוד כמה שניות.')));
        });
      });
    } }, h('label', null, 'הקוד', input), h('button', { class: 'btn primary' }, 'המשך')));
  return [page];
}

/* ---------- ניתוב ---------- */

// כותרות הדפים, כמו בקבצים ש-make-pages.cjs יוצר
const PAGE_TITLES = { "": "בית היוצר - פורום רעיונות לתוכנות", dev: "פיתוחים שפותחו · בית היוצר", catalog: "קטלוג תוכנות · בית היוצר", rules: "חוקי הפורום · בית היוצר", users: "משתמשים · בית היוצר", login: "כניסה והרשמה · בית היוצר", my: "האזור שלי · בית היוצר", leaders: "טבלת מובילים · בית היוצר", 'app-authorize': "חיבור אפליקציה · בית היוצר" };

async function render() {
  const current = ++renderId;
  clearInterval(chatTimer);
  clearInterval(viewersTimer);
  $('popup').hidden = true;
  touchVisit();
  if (freshTopic && !route().startsWith(`topic/${freshTopic.id}`)) freshTopic = null;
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
      catalog: () => catalogView(params),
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
      my: () => myView(arg, params),
      leaders: leadersView,
      'app-authorize': () => appAuthorizeView(params),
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
// שבת וחג: בודקים כל דקה, וגם כשחוזרים לחלון
setInterval(() => { if (!document.hidden) { touchVisit(); checkStatus(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkStatus(); });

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
  checkStatus();
  connect();
});
