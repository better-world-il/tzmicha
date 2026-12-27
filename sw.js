// service worker מינימלי להתקנת האתר כאפליקציה.
// הכול מגיע מהרשת, ולא שומרים כלום: אין קבצים ישנים ואין שמירה של קריאות API.
// בלי חיבור מוצג דף קטן שנמצא כאן בקוד.
const OFFLINE = `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>אין חיבור · בית היוצר</title>
<style>
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; font-family: "Segoe UI", Arial, sans-serif; color: #2b3036; background: #f8f9fa; text-align: center; }
main { padding: 24px; }
h1 { font-size: 24px; margin: 0 0 8px; }
p { color: #646c75; margin: 0 0 18px; }
button { font: inherit; font-weight: 600; background: #1565d8; color: #fff; border: 0; border-radius: 6px; padding: 9px 20px; cursor: pointer; }
</style>
</head>
<body>
<main>
<h1>אין חיבור</h1>
<p>לא הצלחנו להגיע לבית היוצר. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.</p>
<button type="button" onclick="location.reload()">ניסיון נוסף</button>
</main>
<script>addEventListener('online', () => location.reload());</script>
</body>
</html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  // רק מעבר בין דפים. כל שאר הבקשות (קבצים, תמונות, API) עוברות כרגיל בלי התערבות
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() =>
    new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })));
});
