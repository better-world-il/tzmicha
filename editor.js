// פורום צמיחה: עורך הכתיבה והעיצוב של ההודעות
'use strict';

/* ---------- מעיצוב לתצוגה ---------- */

// הכול נבנה כאלמנטים וטקסט (לא HTML), כדי שאי אפשר יהיה להזריק קוד להודעה.
const INLINE = new RegExp([
  '`(?<code>[^`\\n]+)`',
  '!\\[(?<alt>[^\\]\\n]*)\\]\\((?<image>https://[^\\s)]+)\\)',
  '\\[(?<label>[^\\]\\n]+)\\]\\((?<href>https?://[^\\s)]+)\\)',
  '%\\((?<color>#[0-9a-fA-F]{6})\\)\\[(?<colored>[^\\]\\n]+)\\]',
  '\\|\\|(?<spoiler>.+?)\\|\\|',
  '\\*\\*\\*(?<both>.+?)\\*\\*\\*',
  '\\*\\*(?<bold>.+?)\\*\\*',
  '~~(?<strike>.+?)~~',
  '\\*(?<italic>[^\\s*](?:[^*\\n]*[^\\s*])?)\\*',
  '(?<url>https?://[^\\s<>"]+)',
  '(?<![\\p{L}\\p{N}_])@(?<user>[\\p{L}\\p{N}_-]{2,20})',
].join('|'), 'gu');

const outside = (href, ...children) => h('a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, children);

function spoiler(children) {
  const hidden = h('span', { class: 'spoiled', hidden: true }, children);
  const button = h('button', { type: 'button', class: 'spoiler', 'aria-expanded': 'false', onclick: () => {
    hidden.hidden = !hidden.hidden;
    button.setAttribute('aria-expanded', String(!hidden.hidden));
    button.textContent = hidden.hidden ? 'ספוילר: הצגה' : 'ספוילר: הסתרה';
  } }, 'ספוילר: הצגה');
  return [button, hidden];
}

function inline(value, depth = 0) {
  if (depth > 4) return [value];
  const out = [];
  let last = 0;
  for (const match of value.matchAll(INLINE)) {
    const g = match.groups;
    const inner = (text) => inline(text, depth + 1);
    out.push(value.slice(last, match.index));
    last = match.index + match[0].length;
    if (g.code !== undefined) out.push(h('code', { dir: 'auto' }, g.code));
    // מוצגות רק תמונות שהועלו לפורום ונבדקו. תמונה מאתר אחר מוצגת כקישור
    else if (g.image) out.push(g.image.startsWith(`${API}/api/img/`)
      ? h('img', { src: g.image, alt: g.alt, loading: 'lazy', referrerpolicy: 'no-referrer' }) : outside(g.image, g.alt || 'קישור לתמונה'));
    else if (g.href) out.push(outside(g.href, inner(g.label)));
    else if (g.color) out.push(h('span', { class: 'colored', style: `--c:${g.color}` }, inner(g.colored)));
    else if (g.spoiler !== undefined) out.push(...spoiler(inner(g.spoiler)));
    else if (g.both !== undefined) out.push(h('b', null, h('i', null, inner(g.both))));
    else if (g.bold !== undefined) out.push(h('b', null, inner(g.bold)));
    else if (g.strike !== undefined) out.push(h('s', null, inner(g.strike)));
    else if (g.italic !== undefined) out.push(h('i', null, inner(g.italic)));
    else if (g.url) out.push(outside(g.url, g.url));
    else out.push(h('a', { href: `#/user/${encodeURIComponent(g.user)}` }, `@${g.user}`));
  }
  out.push(value.slice(last));
  return out.filter((part) => part !== '');
}

// יישור שורה: |-מרכז-|  ,  |-שמאל  ,  ימין-|  ,  |=לשני הצדדים=|
function alignment(line) {
  if (line.length >= 4 && line.startsWith('|=') && line.endsWith('=|')) return ['justify', line.slice(2, -2)];
  if (line.length >= 4 && line.startsWith('|-') && line.endsWith('-|')) return ['center', line.slice(2, -2)];
  if (line.startsWith('|-')) return ['left', line.slice(2)];
  if (line.endsWith('-|')) return ['right', line.slice(0, -2)];
  return null;
}

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBER = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;

function richText(value) {
  const lines = String(value).replace(/\r\n?/g, '\n').split('\n');
  const root = h('div', { class: 'body', dir: 'auto' });
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) root.append(h('p', null, paragraph.flatMap((line, i) => (i ? [h('br'), ...inline(line)] : inline(line)))));
    paragraph = [];
  };
  // אוסף שורות רצופות שמתאימות לתבנית
  const collect = (start, pattern) => {
    const items = [];
    let i = start;
    for (; i < lines.length && pattern.test(lines[i]); i++) items.push(pattern.exec(lines[i])[1]);
    return [items, i - 1];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match;
    if (line.startsWith('```')) {
      flush();
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
      root.append(h('pre', { dir: 'ltr' }, h('code', null, code.join('\n'))));
    } else if ((match = /^(#{1,3})\s+(.*)$/.exec(line))) {
      flush();
      root.append(h(`h${match[1].length + 2}`, null, inline(match[2])));
    } else if (BULLET.test(line) || NUMBER.test(line)) {
      flush();
      const ordered = NUMBER.test(line);
      const [items, end] = collect(i, ordered ? NUMBER : BULLET);
      root.append(h(ordered ? 'ol' : 'ul', null, items.map((t) => h('li', null, inline(t)))));
      i = end;
    } else if (QUOTE.test(line)) {
      flush();
      const [items, end] = collect(i, QUOTE);
      root.append(h('blockquote', null, items.flatMap((t, n) => (n ? [h('br'), ...inline(t)] : inline(t)))));
      i = end;
    } else if (alignment(line)) {
      flush();
      const [side, text] = alignment(line);
      root.append(h('p', { style: `text-align:${side}` }, inline(text)));
    } else if (line.trim() === '') {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return root;
}

// טקסט נקי לתקציר ברשימת הנושאים
const plainText = (value) => String(value || '')
  .replace(/\|\|.+?\|\|/g, '(ספוילר)')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '(תמונה)')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/%\(#[0-9a-fA-F]{6}\)/g, '')
  .replace(/\*+|~~|`+|^#+\s|\|[-=]|[-=]\|/gm, '');

/* ---------- העורך ---------- */

const TOOL_ICONS = {
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  numbers: 'M10 6h11M10 12h11M10 18h11M4 4h1v5M4 9h2M4 15h2v2H4v3h2',
  code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  quote: 'M7 7H4v6h4c0 2-1 3-3 4M17 7h-3v6h4c0 2-1 3-3 4',
  right: 'M3 6h18M9 12h12M6 18h15',
  center: 'M3 6h18M7 12h10M5 18h14',
  left: 'M3 6h18M3 12h12M3 18h15',
  justify: 'M3 6h18M3 12h18M3 18h18',
  spoiler: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 22 12a17 17 0 0 1-3 3.7M6.6 6.6A17 17 0 0 0 2 12s3 7 10 7a10 10 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  emoji: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  help: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
};
for (const [name, path] of Object.entries(TOOL_ICONS)) ICONS[`tool-${name}`] = path;

const EMOJIS = ['🙂', '😀', '😂', '😉', '😍', '🤔', '😎', '😢', '👍', '👎', '🙏', '👏', '💪', '💡', '🚀', '🎉', '✅', '❌', '⭐', '🔥', '❤️', '🐛', '💻', '📱'];

const HELP = [
  ['**מודגש**', 'טקסט מודגש'], ['*נטוי*', 'טקסט נטוי'], ['~~מחוק~~', 'קו חוצה'], ['# כותרת', 'כותרת (אפשר עד ###)'],
  ['- פריט', 'רשימה'], ['1. פריט', 'רשימה ממוספרת'], ['> ציטוט', 'ציטוט'], ['`קוד`', 'קוד בתוך שורה'], ['```', 'שורה כזו לפני ואחרי קוד ארוך'],
  ['[טקסט](https://...)', 'קישור'], ['%(#d32f2f)[טקסט]', 'צבע'],
  ['|-טקסט-|', 'מרכז'], ['||טקסט||', 'ספוילר'], ['@שם', 'תיוג משתמש'],
];

const MAX_UPLOAD = 1400000; // תווי base64

const asBase64 = (url) => url.slice(url.indexOf(',') + 1);
const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(asBase64(reader.result));
  reader.onerror = () => reject(new Error('לא הצלחתי לקרוא את הקובץ'));
  reader.readAsDataURL(file);
});

// מקטין את התמונה בדפדפן לפני השליחה. הציור מחדש גם מסיר נתוני מיקום שמצלמה שומרת בקובץ
async function shrinkImage(file) {
  if (!/^image\/(jpeg|png|gif|webp|bmp)$/.test(file.type)) throw new Error('אפשר להעלות רק תמונות');
  if (file.type === 'image/gif') {
    // אנימציה נשמרת רק כשהקובץ נשלח כמו שהוא
    const data = await readFile(file);
    if (data.length > MAX_UPLOAD) throw new Error('קובץ ה-GIF גדול מדי (עד 1MB)');
    return data;
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('הקובץ אינו תמונה תקינה'); });
  for (const [side, quality] of [[1600, 0.85], [1280, 0.75], [1000, 0.65]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // צילום מסך קטן נשאר PNG, כדי שהכתב יישאר חד
    if (file.type === 'image/png') {
      const png = asBase64(canvas.toDataURL('image/png'));
      if (png.length < 500000) return png;
    }
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const jpeg = asBase64(canvas.toDataURL('image/jpeg', quality));
    if (jpeg.length <= MAX_UPLOAD) return jpeg;
  }
  throw new Error('התמונה גדולה מדי');
}

// זיהוי קישורים, זהה ל-hasLink ב-worker/worker.js, כדי שהאזהרה תופיע בדיוק כשההודעה תעוכב
const TLDS = ['com', 'net', 'org', 'edu', 'gov', 'il', 'co', 'io', 'me', 'ly', 'app', 'dev', 'info', 'biz', 'xyz', 'online', 'site', 'store', 'tech', 'ai',
  'gl', 'gg', 'to', 'cc', 'tv', 'us', 'uk', 'de', 'fr', 'ru', 'cn', 'in', 'ca', 'au', 'eu', 'nl', 'es', 'it', 'ch', 'pl', 'br', 'jp', 'tk', 'ml', 'ga', 'cf', 'gq',
  'club', 'shop', 'live', 'pro', 'cloud', 'space', 'website', 'fun', 'icu', 'blog', 'art', 'win', 'vip', 'mobi', 'asia', 'fm', 'im', 'ws', 'vc', 'buzz',
  'digital', 'email', 'network', 'software', 'download', 'media', 'world', 'today', 'tools', 'zone', 'news'];
const DOMAIN = new RegExp(`(?<![a-z0-9_-])(?<![a-z0-9_-]\\.)(?:[a-z0-9_-]+\\.)+(?:${TLDS.join('|')})(?![a-z0-9_-])(?:[/?#:][^\\s)]*)?`, 'gi');
const DOTNET = /^(?:asp|vb|ado|ml)\.net$/i;

// קישור לפורום עצמו, או תמונה שהועלתה אליו
function ownLink(address) {
  const clean = address.replace(/[\]\[.,;:!?'"<>*~|`}{]+$/, '');
  if (!/^[\p{L}\p{M}\p{N}_.~:/?#%=&+-]+$/u.test(clean) || clean.indexOf('://', 8) >= 0) return false;
  let url;
  try { url = new URL(clean); } catch { return false; }
  if (url.origin === new URL(API).origin && url.pathname.startsWith('/api/img/')) return true;
  return url.host === location.host && `${url.pathname}/`.startsWith(BASE);
}

// יש בטקסט קישור אל מחוץ לפורום
function hasOutsideLink(content) {
  const rest = String(content).normalize('NFKC').replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/https?:\/\/[^\s)]+/gi, (address) => (ownLink(address) ? ' ' : address));
  if (/[a-z]:\/\/[^\s/]/i.test(rest) || /(?<![a-z0-9])www\.[a-z0-9]/i.test(rest)) return true;
  if (/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}[/:][a-z0-9]/i.test(rest) || /[\p{L}\p{N}-]\.קום(?!\p{L})/u.test(rest)) return true;
  return [...rest.matchAll(DOMAIN)].some(([found]) => !DOTNET.test(found) && !ownLink(`https://${found.replace(/^[-_]+/, '')}`));
}

// עוטף תיבת טקסט בסרגל כלים ובתצוגה מקדימה
function editor(area) {
  area.classList.add('editor-area');
  area.setAttribute('dir', 'auto');
  const preview = h('div', { class: 'editor-preview', 'aria-label': 'תצוגה מקדימה' });
  const draw = () => preview.replaceChildren(area.value ? richText(area.value) : h('div', { class: 'hint' }, 'כאן תופיע התצוגה המקדימה'));

  const changed = () => area.dispatchEvent(new Event('input', { bubbles: true }));
  const replace = (text, start, end, selectFrom, selectTo) => {
    area.setRangeText(text, start, end, 'end');
    area.focus();
    area.setSelectionRange(start + selectFrom, start + selectTo);
    changed();
  };
  // מקיף את הטקסט המסומן (או טקסט לדוגמה) בסימנים
  const wrap = (before, after, sample) => {
    const { selectionStart: start, selectionEnd: end } = area;
    const text = area.value.slice(start, end) || sample;
    replace(before + text + after, start, end, before.length, before.length + text.length);
  };
  // פועל על כל השורות שבסימון
  const lines = (before, after, sample) => {
    const start = area.value.lastIndexOf('\n', area.selectionStart - 1) + 1;
    let end = area.value.indexOf('\n', area.selectionEnd);
    if (end < 0) end = area.value.length;
    const text = area.value.slice(start, end) || sample;
    const result = text.split('\n').map((line) => before + line + after).join('\n');
    replace(result, start, end, before.length, result.length - after.length);
  };
  const block = (before, after, sample) => {
    const start = area.selectionStart;
    const lead = start === 0 || area.value[start - 1] === '\n' ? '' : '\n';
    wrap(lead + before, after, sample);
  };
  const address = (question) => {
    const value = (prompt(question, 'https://') || '').trim();
    if (!value) return null;
    if (/^https:\/\/[^\s()]+$/.test(value)) return value;
    toast('צריך כתובת מלאה שמתחילה ב-https:// בלי רווחים וסוגריים');
    return null;
  };

  const button = (label, content, onclick) => h('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick }, content);
  const tool = (name, label, onclick) => button(label, icon(`tool-${name}`), onclick);

  const panel = h('div', { class: 'editor-panel', hidden: true });
  const openPanel = (name, content) => {
    const same = !panel.hidden && panel.dataset.name === name;
    panel.hidden = same;
    panel.dataset.name = name;
    if (!same) panel.replaceChildren(...content);
  };

  const color = h('input', { type: 'color', value: '#d32f2f', class: 'tool color', title: 'צבע טקסט', 'aria-label': 'צבע טקסט' });
  color.addEventListener('change', (e) => { e.stopPropagation(); wrap(`%(${color.value})[`, ']', 'טקסט צבעוני'); });
  color.addEventListener('input', (e) => e.stopPropagation());

  // העלאת תמונה: מהכפתור, בהדבקה או בגרירה
  let uploading = 0;
  let uploads = 0;
  const upload = async (files) => {
    for (const file of files) {
      const mark = `[מעלה תמונה ${++uploads}...]`;
      replace(mark, area.selectionStart, area.selectionEnd, mark.length, mark.length);
      const send = area.form && area.form.querySelector('.send-button');
      uploading++;
      if (send) send.disabled = true;
      let result = '';
      try {
        const { url, pending } = await api('images', { method: 'POST', body: await shrinkImage(file) });
        result = `![תמונה](${url})\n`;
        if (pending) toast('התמונה נשלחה לבדיקה ותוצג אחרי אישור מנהל');
      } catch (error) {
        toast(error.message);
      }
      const at = area.value.indexOf(mark);
      if (at >= 0) area.setRangeText(result, at, at + mark.length, 'end');
      changed();
      if (--uploading === 0 && send) send.disabled = false;
    }
  };
  const images = (list) => [...list].filter((f) => f && f.type.startsWith('image/'));
  const picker = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  picker.addEventListener('input', (e) => e.stopPropagation());
  picker.addEventListener('change', (e) => { e.stopPropagation(); const files = images(picker.files); picker.value = ''; upload(files); });
  area.addEventListener('paste', (e) => {
    const files = images([...e.clipboardData.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()));
    if (files.length) { e.preventDefault(); upload(files); }
  });
  area.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  area.addEventListener('drop', (e) => {
    const files = images(e.dataTransfer.files);
    if (files.length) { e.preventDefault(); upload(files); }
  });

  let root;
  const showPreview = (on) => {
    root.classList.toggle('no-preview', !on);
    localStorage.setItem('preview', on ? '1' : '0');
  };

  const tools = h('div', { class: 'editor-tools', role: 'toolbar', 'aria-label': 'עיצוב' },
    button('מודגש', h('b', null, 'B'), () => wrap('**', '**', 'טקסט מודגש')),
    button('נטוי', h('i', null, 'I'), () => wrap('*', '*', 'טקסט נטוי')),
    button('כותרת', h('b', null, 'H'), () => lines('## ', '', 'כותרת')),
    button('קו חוצה', h('s', null, 'S'), () => wrap('~~', '~~', 'קו חוצה')),
    tool('list', 'רשימה', () => lines('- ', '', 'פריט')),
    tool('numbers', 'רשימה ממוספרת', () => lines('1. ', '', 'פריט')),
    tool('quote', 'ציטוט', () => lines('> ', '', 'ציטוט')),
    tool('code', 'קוד', () => (area.value.slice(area.selectionStart, area.selectionEnd).includes('\n') || area.selectionStart === area.selectionEnd
      ? block('```\n', '\n```', 'קוד') : wrap('`', '`', 'קוד'))),
    tool('link', 'קישור', () => { const url = address('כתובת הקישור'); if (url) wrap('[', `](${url})`, 'טקסט הקישור'); }),
    tool('upload', 'העלאת תמונה (אפשר גם להדביק או לגרור)', () => picker.click()),
    picker,
    color,
    tool('right', 'יישור לימין', () => lines('', '-|', 'טקסט')),
    tool('center', 'מרכוז', () => lines('|-', '-|', 'טקסט')),
    tool('left', 'יישור לשמאל', () => lines('|-', '', 'טקסט')),
    tool('justify', 'יישור לשני הצדדים', () => lines('|=', '=|', 'טקסט')),
    tool('spoiler', 'ספוילר', () => wrap('||', '||', 'ספוילר')),
    tool('emoji', 'אימוג\'י', () => openPanel('emoji', EMOJIS.map((e) => h('button', { type: 'button', class: 'tool', onclick: () => {
      replace(e, area.selectionStart, area.selectionEnd, e.length, e.length);
      panel.hidden = true;
    } }, e)))),
    h('span', { class: 'spacer' }),
    tool('expand', 'מסך מלא', () => root.classList.toggle('full')),
    tool('eye', 'תצוגה מקדימה', () => showPreview(root.classList.contains('no-preview'))),
    tool('help', 'עזרה', () => openPanel('help', HELP.map(([syntax, meaning]) => h('div', null, h('code', { dir: 'auto' }, syntax), ` ${meaning}`)))),
  );

  // הודעה עם קישור מחכה לאישור מנהל. נבדקות גם הכותרת ושדה הקישור. לצוות אין המתנה
  const linkNote = h('div', { class: 'link-warning', role: 'status', hidden: true }, 'יש בהודעה קישור, ולכן היא תחכה לאישור מנהל לפני הפרסום.');
  const checkLinks = () => {
    const fields = area.form && area.form.elements;
    const text = [fields?.title?.value, fields?.link?.value, area.value].filter(Boolean).join('\n');
    linkNote.hidden = isStaff() || !hasOutsideLink(text);
  };

  root = h('div', { class: `editor${localStorage.getItem('preview') === '0' ? ' no-preview' : ''}` },
    tools, panel, h('div', { class: 'editor-panes' }, area, preview), linkNote);
  area.addEventListener('input', draw);
  area.addEventListener('input', checkLinks);
  // הטופס עוטף את העורך רק אחרי שהוא נבנה
  setTimeout(() => {
    if (area.form) area.form.addEventListener('input', checkLinks);
    checkLinks();
  });
  area.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.code === 'KeyB') { e.preventDefault(); wrap('**', '**', 'טקסט מודגש'); }
    if (e.code === 'KeyI') { e.preventDefault(); wrap('*', '*', 'טקסט נטוי'); }
    if (e.key === 'Enter') { e.preventDefault(); area.form.querySelector('.send-button').click(); }
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { panel.hidden = true; root.classList.remove('full'); } });
  draw();
  return root;
}
