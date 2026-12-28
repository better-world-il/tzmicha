// יוצר את הדפים הקבועים מתוך index.html, כדי שגוגל יקבל אותם כדפים קיימים.
// אחרי כל שינוי ב-index.html מריצים: node make-pages.cjs  ומעלים את כל הקבצים שנוצרו
const fs = require('fs');
const SITE = 'https://better-world-il.github.io/tzmicha/';
const PAGES = {
  catalog: ['קטלוג תוכנות · בית היוצר', 'כל התוכנות, האתרים והאפליקציות שפותחו בבית היוצר.'],
  dev: ['פיתוחים שפותחו · בית היוצר', 'תוכנות, אתרים ואפליקציות שפותחו לפי רעיונות מהפורום.'],
  rules: ['חוקי הפורום · בית היוצר', 'תקנון בית היוצר: הכללים לכתיבה ולפרסום בפורום.'],
  users: ['משתמשים · בית היוצר', 'בעלי הרעיונות והמפתחים של בית היוצר.'],
  login: ['כניסה והרשמה · בית היוצר', 'כניסה לחשבון או הרשמה לבית היוצר.'],
  'app-authorize': ['חיבור אפליקציה · בית היוצר', 'חיבור אפליקציית הפורום לחשבון.'],
};
// דפים שלא מיועדים לגוגל
const UNLISTED = ['app-authorize'];
const home = fs.readFileSync('index.html', 'utf8');
for (const [name, [title, description]] of Object.entries(PAGES)) {
  let page = home
    .replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, (m, start) => start + description)
    .replace(/(<link rel="canonical" href=")[^"]*/, (m, start) => start + SITE + name);
  if (UNLISTED.includes(name)) page = page.replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">');
  fs.writeFileSync(`${name}.html`, page);
}
// 404.html מציג את שאר הדפים (נושאים ופרופילים), ולכן בלי "כתובת ראשית" שתפנה לדף הבית
fs.writeFileSync('404.html', home.replace(/[ \t]*<link rel="canonical"[^>]*>\r?\n/, ''));
fs.writeFileSync('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + ['', ...Object.keys(PAGES).filter((name) => !UNLISTED.includes(name))].map((p) => `  <url><loc>${SITE}${p}</loc></url>\n`).join('') + '</urlset>\n');

// ---- דפי נושאים לגוגל ----
// node make-pages.cjs --site <תיקייה>  בונה עותק של האתר עם דף לכל נושא.
// רץ אוטומטית ב-GitHub (.github/workflows/pages.yml). הדפים לא נשמרים במאגר,
// ולכן נושא שנמחק נעלם מהאתר בריצה הבאה ולא נשאר בהיסטוריה.
const path = require('path');
const API = 'https://tzmicha.0583283388z.workers.dev/api/';

const esc = (text) => String(text || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// כמו slug ב-app.js
const slug = (title) => String(title || '').replace(/["'׳״]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 80).replace(/^-|-$/g, '');
const plain = (text) => String(text || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[*_`#>~|]+/g, ' ').replace(/\s+/g, ' ').trim();

async function get(url) {
  const res = await fetch(API + url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`); // בתקלה לא מפרסמים, והאתר הקודם נשאר
  return res.json();
}

async function buildSite(out) {
  const skip = new Set(['.git', '.github', '.claude', '.wrangler', path.basename(out)]);
  fs.mkdirSync(out, { recursive: true });
  for (const name of fs.readdirSync('.')) if (!skip.has(name)) fs.cpSync(name, path.join(out, name), { recursive: true });

  const topics = [];
  for (let page = 0; page < 500; page++) {
    const data = await get(`topics?page=${page}`);
    topics.push(...data.topics);
    if (!data.more) break;
  }

  const urls = [];
  for (const { id } of topics) {
    if (!Number.isInteger(id)) throw new Error('מספר נושא לא תקין');
    const { topic, replies } = await get(`topics/${id}`);
    const name = slug(topic.title);
    const url = `${SITE}topic/${id}${name ? `/${encodeURIComponent(name)}` : ''}`;
    const posts = [topic, ...replies].map((post) => `<article><b>${esc(post.author)}</b><p>${esc(plain(post.body))}</p></article>`).join('');
    const page = home
      .replace(/<title>.*?<\/title>/, () => `<title>${esc(topic.title)} · בית היוצר</title>`)
      .replace(/(<meta name="description" content=")[^"]*/, (m, start) => start + esc(plain(topic.body).slice(0, 160)))
      .replace(/(<link rel="canonical" href=")[^"]*/, (m, start) => start + url)
      .replace('<div id="view"></div>', () => `<div id="view"><h1>${esc(topic.title)}</h1>${posts}</div>`);
    const folder = path.join(out, 'topic', String(id));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(`${folder}.html`, page);
    if (name) fs.writeFileSync(path.join(folder, `${name}.html`), page);
    urls.push(url);
  }

  const map = path.join(out, 'sitemap.xml');
  fs.writeFileSync(map, fs.readFileSync(map, 'utf8').replace('</urlset>', () => urls.map((u) => `  <url><loc>${u}</loc></url>\n`).join('') + '</urlset>'));
  console.log(`נבנו ${urls.length} דפי נושאים`);
}

const flag = process.argv.indexOf('--site');
if (flag > 0) buildSite(process.argv[flag + 1]).catch((error) => { console.error(error.message); process.exit(1); });
