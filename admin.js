// פורום צמיחה: מסך הניהול, דיווחים ופעולות על משתמשים
'use strict';

const REPORT_REASONS = ['ספאם או פרסומת', 'תוכן לא ראוי', 'פגיעה באדם', 'פרטים אישיים', 'תוכנה או קישור מזיקים', 'אחר'];
const roleName = (u) => (u.isAdmin ? 'מנהל' : u.isMod ? 'מנחה' : 'משתמש');
const dateTime = (time) => new Date(time).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });

/* ---------- חלונות ---------- */

function openDialog(title, ...content) {
  const dialog = h('dialog', { class: 'dialog', 'aria-label': title });
  dialog.append(h('div', { class: 'dialog-head' }, h('h2', null, title),
    h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'סגירה')), ...content.filter(Boolean));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

// טופס בתוך חלון: השגיאה מוצגת בתוכו, כי הודעה רגילה מוסתרת מאחורי החלון
function dialogForm(fields, label, send) {
  const error = h('div', { class: 'error', role: 'alert' });
  return h('form', { class: 'stack dialog-part', onsubmit: async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    error.textContent = '';
    try { await send(Object.fromEntries(new FormData(e.currentTarget))); } catch (failure) { error.textContent = failure.message; }
    button.disabled = false;
  } }, fields, error, h('button', { class: 'btn primary' }, label));
}

function reportDialog(kind, id) {
  const dialog = openDialog('דיווח לצוות הפורום', dialogForm([
    h('label', null, 'סיבה', h('select', { name: 'reason', required: true },
      h('option', { value: '' }, 'בחרו סיבה'), REPORT_REASONS.map((r) => h('option', { value: r }, r)))),
    h('label', null, 'פירוט (לא חובה)', h('textarea', { name: 'details', maxlength: 500, rows: 3 })),
  ], 'שליחת דיווח', async (values) => {
    await api('reports', { method: 'POST', body: { kind, id, ...values } });
    dialog.close();
    toast('הדיווח נשלח לצוות');
  }));
}

// אזהרה, חסימה ותפקיד. השרת בודק את ההרשאות שוב
function manageUser(user) {
  const me = state.user;
  const self = me.username === user.username;
  const canAct = !self && !user.isAdmin && (me.isAdmin || !user.isMod);
  let dialog;
  const post = async (action, body, done) => {
    await api(`users/${encodeURIComponent(user.username)}/${action}`, { method: 'POST', body });
    dialog.close();
    toast(done);
    await render();
  };
  const parts = [h('p', { class: 'hint' }, `${roleName(user)}${user.blocked ? ' · חסום' : ''}`)];
  if (canAct) {
    parts.push(dialogForm(
      h('label', null, 'אזהרה', h('textarea', { name: 'reason', required: true, minlength: 3, maxlength: 500, rows: 2, placeholder: 'המשתמש יראה את הנוסח הזה' })),
      'שליחת אזהרה', (values) => post('warn', values, 'האזהרה נשלחה')));
    parts.push(dialogForm([
      h('label', null, user.blocked ? 'שינוי החסימה' : 'חסימה', h('select', { name: 'days', value: '1' },
        [['1', 'יום אחד'], ['3', 'שלושה ימים'], ['7', 'שבוע'], ['30', 'חודש'], me.isAdmin ? ['0', 'ללא הגבלת זמן'] : null]
          .filter(Boolean).map(([value, text]) => h('option', { value }, text)))),
      h('label', null, 'סיבה (המשתמש יראה אותה)', h('input', { name: 'reason', maxlength: 300 })),
    ], 'חסימה', (values) => post('block', { blocked: true, days: Number(values.days), reason: values.reason }, 'המשתמש נחסם')));
    if (user.blocked) parts.push(dialogForm(null, 'ביטול החסימה', () => post('block', { blocked: false }, 'החסימה בוטלה')));
  }
  if (me.isAdmin && !self) {
    parts.push(dialogForm(
      h('label', null, 'תפקיד', h('select', { name: 'role', value: user.isAdmin ? 'admin' : user.isMod ? 'mod' : 'user' },
        h('option', { value: 'user' }, 'משתמש'), h('option', { value: 'mod' }, 'מנחה'), h('option', { value: 'admin' }, 'מנהל'))),
      'שמירת התפקיד', async (values) => {
        if (values.role === 'admin' && !confirm(`להפוך את ${user.username} למנהל עם כל ההרשאות?`)) return;
        await post('role', values, 'התפקיד נשמר');
      }));
  }
  if (parts.length === 1) parts.push(h('p', null, self ? 'אי אפשר לבצע פעולות על עצמך.' : 'אין לך הרשאה לפעול מול המשתמש הזה.'));
  dialog = openDialog(user.username, ...parts);
}

/* ---------- לוח בקרה ---------- */

// עמודות ל-14 הימים האחרונים, עם קריאת ערך בריחוף ותצוגת טבלה
function barChart(title, rows) {
  const pad = (n) => String(n).padStart(2, '0');
  const byDay = Object.fromEntries(rows.map((r) => [r.day, r.n]));
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 86400000);
    return { label: `${d.getDate()}.${d.getMonth() + 1}`, n: byDay[`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`] || 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.n));
  const total = `סך הכל: ${days.reduce((sum, d) => sum + d.n, 0)}`;
  const readout = h('div', { class: 'hint' }, total);
  const show = (text) => () => { readout.textContent = text; };
  return h('section', { class: 'chart' }, h('h3', null, title), readout,
    h('div', { class: 'chart-max' }, String(max)),
    h('div', { class: 'bars' }, days.map((d) => h('span', {
      class: 'col', tabindex: 0, role: 'img', 'aria-label': `${d.label}: ${d.n}`,
      onmouseenter: show(`${d.label}: ${d.n}`), onfocus: show(`${d.label}: ${d.n}`), onmouseleave: show(total), onblur: show(total),
    }, h('span', { class: 'bar', style: `height:${(d.n / max) * 100}%` })))),
    h('div', { class: 'axis' }, h('span', null, days[0].label), h('span', null, days[13].label)),
    h('details', null, h('summary', null, 'טבלה'), h('table', { class: 'table' }, h('tbody', null,
      days.map((d) => h('tr', null, h('td', null, d.label), h('td', null, String(d.n))))))));
}

async function adminStatsTab() {
  const data = await api(`admin/stats?tz=${-new Date().getTimezoneOffset()}`);
  const c = data.counts;
  const tile = (label, value, href) => h(href ? 'a' : 'div', { class: 'tile', href }, h('b', null, short(value)), h('span', null, label));
  const list = (title, items, empty) => h('section', { class: 'box' }, h('h3', null, title), items.length ? h('ul', null, items) : h('p', { class: 'hint' }, empty));
  return [
    h('div', { class: 'tiles' },
      tile('ממתינים לאישור', state.openPending, '#/admin/pending'), tile('דיווחים פתוחים', c.reports, '#/admin/reports'), tile('נושאים בלי תגובה', c.unanswered), tile('משתמשים', c.users, '#/admin/users'),
      tile('חדשים השבוע', c.usersWeek), tile('נושאים', c.topics), tile('תגובות', c.replies),
      tile('חסומים', c.blocked), tile('בסל המיחזור', c.trash, '#/admin/trash')),
    h('div', { class: 'charts' }, barChart('הרשמות ביום', data.daily.users), barChart('נושאים ביום', data.daily.topics), barChart('תגובות ביום', data.daily.replies)),
    list('ממתינים לתגובה', data.waiting.map((t) => h('li', null, h('a', { href: `#/topic/${t.id}` }, t.title), h('span', { class: 'hint' }, ` · ${ago(t.createdAt)}`))), 'כל הנושאים קיבלו תגובה'),
    list('משתמשים חדשים', data.newUsers.map((u) => h('li', null, userLink(u.username), h('span', { class: 'hint' }, ` · ${ago(u.createdAt)}`))), 'אין משתמשים'),
  ];
}

/* ---------- דיווחים, משתמשים, סל מיחזור והגדרות ---------- */

const reload = async () => { await refreshMe(); await render(); };

async function adminReportsTab() {
  const { reports } = await api('admin/reports');
  const groups = new Map();
  for (const r of reports) {
    const key = `${r.kind}:${r.targetId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  if (!groups.size) return [h('div', { class: 'empty' }, 'אין דיווחים פתוחים')];
  return [...groups.values()].sort((a, b) => b.length - a.length).map((list) => {
    const first = list[0];
    const handle = (action, question) => (e) => {
      if (question && !confirm(question)) return;
      act(e.currentTarget, async () => {
        await api('admin/reports', { method: 'POST', body: { kind: first.kind, id: first.targetId, action } });
        await reload();
      });
    };
    return h('article', { class: 'box' },
      h('div', null, h('b', null, first.kind === 'message' ? 'הודעה פרטית' : first.kind === 'reply' ? 'תגובה בנושא: ' : 'נושא: '),
        first.kind === 'message' ? null : first.deleted ? first.title : h('a', { href: `#/topic/${first.topicId}` }, first.title),
        first.author ? [' · מאת ', userLink(first.author)] : null),
      h('blockquote', { class: 'excerpt' }, plainText(first.excerpt)),
      h('ul', null, list.map((r) => h('li', null, h('b', null, r.reason), r.details ? ` – ${r.details}` : '',
        h('span', { class: 'hint' }, ` · ${r.reporter} · ${ago(r.createdAt)}`)))),
      first.deleted ? h('p', { class: 'hint' }, 'התוכן כבר נמחק.') : null,
      h('div', { class: 'actions' },
        first.deleted ? null : h('button', { type: 'button', class: 'btn primary', onclick: handle('delete', 'למחוק את התוכן?') }, 'מחיקת התוכן'),
        h('button', { type: 'button', class: 'btn', onclick: handle('dismiss') }, 'סגירה בלי פעולה'),
        first.author ? h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
          manageUser((await api(`users/${encodeURIComponent(first.author)}`)).user);
        }) }, 'פעולות על הכותב') : null));
  });
}

const PENDING_KINDS = { topic: 'נושא חדש', reply: 'תגובה', edit: 'עריכת נושא', message: 'הודעה פרטית', image: 'תמונה' };

async function adminPendingTab() {
  const { items } = await api('admin/pending');
  if (!items.length) return [h('div', { class: 'empty' }, 'אין שום דבר שממתין לאישור')];
  return items.map((item) => {
    const handle = (action, question) => (e) => {
      if (question && !confirm(question)) return;
      act(e.currentTarget, async () => {
        await api('admin/pending', { method: 'POST', body: { id: item.id, action } });
        await reload();
      });
    };
    // תמונה חשודה מוצגת רק כשהמנהל בוחר לראות אותה
    const picture = item.kind === 'image' ? h('div', null) : null;
    if (picture) picture.append(h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
      const { src } = await api(`admin/pending/${item.id}`);
      picture.replaceChildren(h('img', { src, alt: 'התמונה הממתינה', class: 'held-image' }));
    }) }, 'הצגת התמונה'));
    return h('article', { class: 'box' },
      h('div', null, h('b', null, PENDING_KINDS[item.kind]), ' · מאת ', userLink(item.author),
        item.to ? ` · אל ${item.to}` : null, item.topicTitle ? ` · בנושא: ${item.topicTitle}` : null,
        h('span', { class: 'hint' }, ` · ${ago(item.createdAt)}`)),
      h('div', { class: 'hint' }, `נעצר בגלל: ${item.reason}`),
      item.title ? h('h3', null, item.title) : null,
      item.body ? h('blockquote', { class: 'excerpt held' }, item.body) : null,
      item.link ? h('div', { class: 'hint', dir: 'ltr' }, item.link) : null,
      picture,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn primary', onclick: handle('approve') }, 'אישור ופרסום'),
        h('button', { type: 'button', class: 'btn', onclick: handle('reject', 'לדחות? התוכן יימחק ולא יפורסם.') }, 'דחייה')));
  });
}

async function adminMessagesTab(params) {
  const a = params.get('a');
  const b = params.get('b');
  if (a && b) {
    const { messages } = await api(`admin/messages?${new URLSearchParams({ a, b })}`);
    return [h('a', { class: 'btn', href: '#/admin/messages' }, 'לכל השיחות'), h('h2', null, `${a} ו${b}`),
      messages.map((m) => h('div', { class: 'box' }, h('b', null, m.author), h('span', { class: 'hint' }, ` · ${dateTime(m.createdAt)}`),
        h('blockquote', { class: 'excerpt held' }, m.body)))];
  }
  const { chats } = await api('admin/messages');
  if (!chats.length) return [h('div', { class: 'empty' }, 'עדיין אין הודעות פרטיות')];
  return chats.map((c) => h('a', { class: 'note', href: hashFor('admin/messages', { a: c.a, b: c.b }) },
    h('div', { class: 'content' }, h('b', null, `${c.a} ו${c.b}`), h('div', { class: 'hint' }, `${c.n} הודעות · ${ago(c.createdAt)}`))));
}

async function adminUsersTab(params) {
  const search = params.get('q') || '';
  const page = Number(params.get('page')) || 0;
  const data = await api(`admin/users?q=${encodeURIComponent(search)}&page=${page}`);
  const go = (n) => { location.hash = hashFor('admin/users', { q: search, page: n || '' }); };
  const status = (u) => (u.blocked ? `חסום ${u.blockedUntil ? `עד ${dateTime(u.blockedUntil)}` : 'ללא הגבלה'}${u.blockReason ? ` (${u.blockReason})` : ''}` : 'פעיל');
  return [
    h('form', { class: 'toolbar', role: 'search', onsubmit: (e) => { e.preventDefault(); location.hash = hashFor('admin/users', { q: e.target.q.value.trim() }); } },
      h('input', { type: 'search', name: 'q', value: search, placeholder: 'חיפוש לפי שם', 'aria-label': 'חיפוש משתמש', style: 'flex:1' }),
      h('button', { class: 'btn' }, 'חפש')),
    data.users.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['שם', 'תפקיד', 'הצטרף', 'נושאים', 'תגובות', 'אזהרות', 'מצב', ''].map((t) => h('th', null, t)))),
      h('tbody', null, data.users.map((u) => h('tr', null,
        h('td', null, userLink(u.username)), h('td', null, roleName(u)), h('td', null, ago(u.createdAt)),
        h('td', null, String(u.topics)), h('td', null, String(u.replies)), h('td', null, String(u.warnings)), h('td', null, status(u)),
        h('td', null, h('button', { type: 'button', class: 'btn', onclick: () => manageUser(u) }, 'פעולות')))))))
      : h('div', { class: 'empty' }, 'לא נמצאו משתמשים'),
    h('div', { class: 'actions' },
      page > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => go(page - 1) }, 'לעמוד הקודם') : null,
      data.more ? h('button', { type: 'button', class: 'btn', onclick: () => go(page + 1) }, 'לעמוד הבא') : null),
  ];
}

async function adminTrashTab() {
  const { topics } = await api('admin/trash');
  if (!topics.length) return [h('div', { class: 'empty' }, 'סל המיחזור ריק')];
  return topics.map((t) => h('article', { class: 'box' },
    h('div', null, h('b', null, t.title), h('span', { class: 'hint' }, t.type === 'dev' ? ' · פיתוח' : ' · רעיון'), ' · מאת ', userLink(t.author)),
    h('div', { class: 'hint' }, `נמחק ${t.deletedAt ? ago(t.deletedAt) : ''}${t.deletedBy ? ` על ידי ${t.deletedBy}` : ''}`),
    h('blockquote', { class: 'excerpt' }, plainText(t.excerpt)),
    h('button', { type: 'button', class: 'btn', onclick: (e) => act(e.currentTarget, async () => {
      await api(`topics/${t.id}/restore`, { method: 'POST' });
      toast('הנושא שוחזר');
      await reload();
    }) }, 'שחזור')));
}

async function adminImagesTab(params) {
  const page = Number(params.get('page')) || 0;
  const data = await api(`admin/images?page=${page}`);
  const mb = (bytes) => Math.round(bytes / 1048576 * 10) / 10;
  if (!data.images.length) return [h('div', { class: 'empty' }, 'עדיין לא הועלו תמונות')];
  const go = (n) => { location.hash = hashFor('admin/images', { page: n || '' }); };
  return [
    h('p', { class: 'hint' }, `אחסון תמונות: ${mb(data.used)} מתוך ${mb(data.limit)}MB`),
    h('div', { class: 'gallery' }, data.images.map((image) => h('figure', null,
      h('a', { href: image.url, target: '_blank', rel: 'noopener noreferrer' }, h('img', { src: image.url, alt: '', loading: 'lazy' })),
      h('figcaption', { class: 'hint' }, userLink(image.username), ` · ${ago(image.createdAt)} · ${Math.ceil(image.size / 1024)}KB`),
      h('button', { type: 'button', class: 'btn', onclick: (e) => {
        if (!confirm('למחוק את התמונה? בפוסט שבו היא מופיעה היא תפסיק להופיע.')) return;
        act(e.currentTarget, async () => { await api(`img/${image.name}`, { method: 'DELETE' }); await render(); });
      } }, 'מחיקה')))),
    h('div', { class: 'actions' },
      page > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => go(page - 1) }, 'לעמוד הקודם') : null,
      data.more ? h('button', { type: 'button', class: 'btn', onclick: () => go(page + 1) }, 'לעמוד הבא') : null),
  ];
}

async function adminSettingsTab() {
  const data = await api('admin/settings');
  const lines = (value) => value.split('\n');
  return [h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const fields = e.currentTarget.elements;
    act(e.submitter, async () => {
      await api('admin/settings', { method: 'POST', body: { rules: lines(fields.rules.value), banner: fields.banner.value, words: lines(fields.words.value) } });
      toast('ההגדרות נשמרו');
      await reload();
    });
  } },
  h('label', null, 'חוקי הפורום (חוק בכל שורה)', h('textarea', { name: 'rules', rows: 10 }, data.rules.join('\n'))),
  h('label', null, 'הודעה בראש האתר (ריק = בלי הודעה)', h('input', { name: 'banner', maxlength: 300, value: data.banner })),
  h('label', null, 'מילים חסומות (מילה או ביטוי בכל שורה)', h('textarea', { name: 'words', rows: 8 }, data.words.join('\n')),
    h('span', { class: 'hint' }, 'נבדקות בנושאים, בתגובות, בצ׳אט ובשמות משתמש חדשים. המילה נחסמת גם עם אותיות כמו ו, ה, ב לפניה.')),
  h('button', { class: 'btn primary' }, 'שמירה'))];
}

async function adminView(tab, params) {
  if (!requireLogin()) return [];
  if (!isStaff()) return [h('div', { class: 'box error' }, 'העמוד הזה לצוות הניהול בלבד')];
  const tabs = [['stats', 'לוח בקרה'], ['pending', 'ממתינים לאישור'], ['reports', 'דיווחים'], ['users', 'משתמשים'], ['images', 'תמונות'],
    state.user.isAdmin ? ['messages', 'הודעות פרטיות'] : null, ['trash', 'סל מיחזור'],
    state.user.isAdmin ? ['settings', 'הגדרות'] : null].filter(Boolean);
  const views = { stats: adminStatsTab, pending: adminPendingTab, messages: adminMessagesTab, reports: adminReportsTab, users: adminUsersTab, images: adminImagesTab, trash: adminTrashTab, settings: adminSettingsTab };
  const name = tabs.some(([key]) => key === tab) ? tab : 'stats';
  return [
    h('h1', null, 'ניהול'),
    h('nav', { class: 'admin-tabs' }, tabs.map(([key, label]) => h('a', { href: `#/admin/${key}`, class: key === name ? 'active' : null }, label,
      key === 'reports' && state.openReports ? h('span', { class: 'badge' }, String(state.openReports)) : null,
      key === 'pending' && state.openPending ? h('span', { class: 'badge' }, String(state.openPending)) : null))),
    ...(await views[name](params)),
  ];
}
