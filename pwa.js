// התקנת האתר כאפליקציה. עומד בפני עצמו, בלי תלות ב-app.js.
(() => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/tzmicha/sw.js', { scope: '/tzmicha/' }).catch(() => {});
  }

  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let offer = null; // הבקשה שהדפדפן שלח. אפשר להשתמש בה פעם אחת
  let box = null;

  function hide() {
    offer = null;
    if (box) box.hidden = true;
  }

  function show() {
    if (!box) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = 'התקנה כאפליקציה';
      button.addEventListener('click', async () => {
        const request = offer;
        if (!request) return;
        hide();
        request.prompt();
      });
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
    if (installed()) return;
    event.preventDefault();
    offer = event;
    show();
  });
  addEventListener('appinstalled', hide);
})();
