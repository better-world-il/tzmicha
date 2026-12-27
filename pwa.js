// התקנת האתר כאפליקציה. עומד בפני עצמו, בלי תלות ב-app.js.
(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/tzmicha/sw.js', { scope: '/tzmicha/' }).catch(() => {});
  }

  // בווינדוס מורידים את אפליקציית המחשב. בתוך האפליקציה עצמה אין כפתור
  const SETUP = 'https://github.com/better-world-il/tzmicha/releases/download/app-v3.0.0/BeitHayotzer-Setup.exe';
  const inApp = /Electron/i.test(navigator.userAgent);
  const windows = /Windows/i.test(navigator.userAgent);

  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let offer = null; // הבקשה שהדפדפן שלח. אפשר להשתמש בה פעם אחת
  let box = null;

  function hide() {
    offer = null;
    if (box) box.hidden = true;
  }

  function show() {
    if (!box) {
      const button = document.createElement(windows ? 'a' : 'button');
      button.className = 'btn';
      if (windows) {
        button.href = SETUP;
        button.textContent = 'הורדת האפליקציה למחשב';
      } else {
        button.type = 'button';
        button.textContent = 'התקנה כאפליקציה';
        button.addEventListener('click', () => {
          const request = offer;
          if (!request) return;
          hide();
          request.prompt();
        });
      }
      box = document.createElement('div');
      box.id = 'install';
      box.style.cssText = 'text-align: center; margin: -8px 0 14px;';
      box.append(button);
      // מתחת לכותרת, מחוץ לאזורים ש-app.js מצייר מחדש
      const header = document.querySelector('header.brand');
      if (header) header.after(box);
      else document.body.prepend(box);
    }
    box.hidden = false;
  }

  addEventListener('beforeinstallprompt', (event) => {
    if (installed() || windows || inApp) return;
    event.preventDefault();
    offer = event;
    show();
  });
  addEventListener('appinstalled', () => { if (!windows) hide(); });
  if (windows && !inApp) show();
})();
