# בית היוצר: איך מעלים לאוויר

**התחברות עם גוגל (אופציונלי):** ב-Google Cloud יוצרים "מזהה לקוח OAuth" מסוג אפליקציית אינטרנט, עם המקור `https://better-world-il.github.io`, ושמים אותו ב-`GOOGLE_CLIENT_ID` בקובץ `worker/wrangler.toml`.

שני חלקים, שניהם בחינם:

- **השרת והנתונים** ב-Cloudflare (הקובץ `worker/worker.js`).
- **האתר** ב-GitHub Pages (הקבצים `index.html`, `app.js`, `editor.js`, `admin.js`, `config.js`, `style.css`, `logo.png`, `logo-full.png`, `loading.gif`).

שמות הכפתורים בדשבורדים משתנים מדי פעם. אם משהו לא נמצא, מחפשים שם דומה.

## שלב 1: השרת ב-Cloudflare

1. נכנסים ל-https://dash.cloudflare.com (פותחים חשבון אם אין).
2. **מסד הנתונים:** בתפריט `Storage & Databases` ואז `D1 SQL Database`, לוחצים `Create`. שם: `tzmicha`.
3. **השרת:** בתפריט `Workers & Pages` לוחצים `Create`, בוחרים `Start with Hello World`, נותנים שם `tzmicha` ולוחצים `Deploy`.
4. לוחצים `Edit code`, מוחקים את מה שכתוב, מדביקים את כל התוכן של `worker/worker.js` ולוחצים `Deploy`.
5. **חיבור המסד לשרת:** בעמוד ה-Worker נכנסים ל-`Bindings`, לוחצים `Add binding`, בוחרים `D1 database`.
   - Variable name: `DB` (באותיות גדולות, בדיוק כך)
   - Database: `tzmicha`
6. מעתיקים את כתובת ה-Worker. היא נראית כך: `https://tzmicha.השם-שלך.workers.dev`

בדיקה: פותחים בדפדפן את הכתובת ובסופה `/api/topics`. אמור להופיע `{"topics":[],"more":false}`.

אין צורך ליצור טבלאות. השרת יוצר אותן לבד.

## שלב 2: כתובת השרת בתוך האתר

פותחים את `config.js` ומדביקים את הכתובת בין הגרשיים, בלי `/` בסוף:

```js
apiUrl: 'https://tzmicha.השם-שלך.workers.dev',
```

## שלב 3: האתר ב-GitHub

1. ב-https://github.com לוחצים `New repository`, שם למשל `tzmicha`, בוחרים `Public`, ולוחצים `Create repository`.
2. לוחצים `uploading an existing file`, גוררים את `index.html`, `app.js`, `editor.js`, `admin.js`, `config.js`, `style.css`, `logo.png`, `logo-full.png`, `loading.gif`, ולוחצים `Commit changes`.
3. נכנסים ל-`Settings` ואז `Pages`. תחת `Branch` בוחרים `main` ו-`/ (root)` ולוחצים `Save`.
4. אחרי דקה או שתיים מופיעה שם הכתובת של האתר: `https://השם-שלך.github.io/tzmicha/`

## שלב 4: מיד אחרי ההעלאה

**נרשמים ראשונים.** המשתמש הראשון שנרשם הוא מנהל הפורום, ויכול למחוק נושאים ותגובות ולחסום משתמשים.

מומלץ: ב-Cloudflare, בעמוד ה-Worker, תחת `Settings` ואז `Variables and Secrets`, מוסיפים משתנה `ALLOWED_ORIGIN` עם הערך `https://השם-שלך.github.io` (בלי `/` ובלי שם המאגר).

## אימות טלפון (לא חובה)

הנרשם מתקשר לקו שלכם בימות המשיח, שומע קוד בן 4 ספרות ומקליד אותו באתר. המערכת לא מחייגת לאף אחד.

**ב-Cloudflare:** בעמוד ה-Worker, תחת `Settings` ואז `Variables and Secrets`, מוסיפים שני משתנים מסוג `Secret`:

- `VERIFY_PHONE`: מספר הטלפון של המערכת בימות המשיח.
- `YEMOT_SECRET`: סיסמה ארוכה שאתם ממציאים, באותיות באנגלית ובספרות. לא משנים אותה אחר כך, אחרת אותו טלפון יוכל להירשם שוב.

**בימות המשיח:** בקובץ `ext.ini` של השלוחה הראשית כותבים:

```ini
type=api
api_link=https://tzmicha.השם-שלך.workers.dev/api/yemot
api_url_post=yes
api_add_0=key=אותה-סיסמה
api_hangup_send=no
```

כל עוד שני המשתנים לא מוגדרים, ההרשמה עובדת בלי אימות טלפון.

## טוב לדעת

- **סינון אינטרנט:** צריך ש-`github.io` ו-`workers.dev` יהיו פתוחים אצל הגולשים.
- **סיסמאות:** אין שחזור סיסמה, כי לא אוספים מייל.
- **מגבלות החינם:** למסלול החינמי של Cloudflare יש מכסה יומית. לפורום בתחילת דרכו היא אמורה להספיק, ואפשר לעקוב בדשבורד.
- **שינוי שם הפורום:** בקובץ `config.js`.
- **חוקי הפורום:** כתבתי נוסח התחלתי. לשינוי, מחפשים `rulesView` בקובץ `app.js`.

## העלאת תמונות

התמונות נשמרות במסד הנתונים של Cloudflare, ואין צורך להגדיר שום דבר.

- הדפדפן מקטין כל תמונה לפני השליחה.
- כל משתמש יכול להעלות עד 20 תמונות בשעה.
- נפח התמונות מוגבל ל-300MB, כדי שיישאר מקום לשאר הפורום.
- מחיקה: בניהול, בלשונית "תמונות".
