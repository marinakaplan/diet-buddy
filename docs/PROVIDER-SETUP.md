# הגדרת ספקי AI בצורה מאובטחת

**כללים:**

- מפתח לא נכנס לקוד, לגיט, לדפדפן, ללוגים או לצ'אט, כולל הצ'אט איתי.
- מפתח נשמר רק כ-Secret ב-Cloudflare.
- אין להפעיל ספק בתשלום בלי אישור מפורש.

## 1. השגת מפתח

| ספק | איפה | מה לבחור |
|---|---|---|
| Anthropic | console.anthropic.com ← Settings ← API Keys ← Create Key | <ul><li>Workspace נפרד בשם "mila-staging".</li><li>ב-Limits: תקרת חיוב חודשית, למשל $20 לבדיקות.</li><li>מפתח נפרד לייצור, רק כשמגיעים לשם.</li></ul> |
| OpenAI | platform.openai.com ← Project ← API keys | <ul><li>פרויקט נפרד "mila-staging".</li><li>ב-Limits: Budget חודשי.</li><li>מפתח מוגבל לפרויקט.</li></ul> |
| Google (Gemini) | aistudio.google.com ← Get API key | <ul><li>מפתח בפרויקט Cloud עם חיוב.</li><li>ב-Cloud Console: Budget & alerts.</li><li>שימו לב: בשכבה החינמית Google עשויה להשתמש בתוכן לשיפור המודלים. **לשימוש עם מידע של משתמשות, רק השכבה בתשלום.**</li></ul> |

**לפני מידע אמיתי של משתמשות:** לבדוק את תנאי שמירת הנתונים של כל ספק. הנושא כלול ב-`docs/review/LEGAL-PRIVACY-REVIEW.md`.

## 2. שמירת המפתח (רק את מריצה את זה, במחשב שלך או בלוח הבקרה)

**סביבת הבדיקות** (העובד `mila-staging`):

```bash
npx wrangler secret put ANTHROPIC_API_KEY      # מדביקים את המפתח כשמתבקש. הוא לא מוצג ולא נשמר בהיסטוריה
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put GEMINI_API_KEY
```

או בלוח הבקרה: Workers & Pages ← mila-staging ← Settings ← Variables and Secrets ← Add ← Type: **Secret**.

**ייצור** (`mila`): אותו דבר עם `--env production`. רק אחרי שהשערים ב-`BETA-READINESS.md` עברו, ובאישור נפרד.

## 3. מה עוד צריך כדי שמודל חיצוני יפעל (נאכף בקוד, בכוונה)

1. **הסוד קיים.** בלעדיו הספק מדולג.
2. **הדגל `ai_external`** פתוח ב-admins או ב-beta, בניהול ← מאמנת.
3. **הסכמה של המשתמשת** ל"עיבוד אצל ספק חיצוני". בלעדיה, השיחה שלה נשארת ב-Workers AI או בכללים.
4. **הניתוב** כולל את המודל, בניהול ← מאמנת ← ניתוב. לדוגמה, לשיחה: `anthropic:claude-sonnet-5-5`, `workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast`.
5. **תקרות:**
   - `AI_DAILY_USD` (ברירת מחדל $2 ביום לכל המערכת).
   - תקרה לכל משתמשת.
   - מתג חירום `ai_kill`.
   - כיבוי ספק במרכז השליטה.

## 4. הרצת הבנצ'מרק על מודל חזק (סביבת הבדיקות)

```bash
npx wrangler secret put BENCH_EXTERNAL     # הערך: true (בלעדיו: external_not_approved)
npx wrangler secret put BENCH_USD          # אופציונלי, תקרה יומית לבדיקות. ברירת מחדל 3
# ואז, מהסביבה שמריצה את הבדיקות (עם עוגיית מנהלת של סביבת הבדיקות, לא מפתח):
MILA_COOKIE=... node tests/sim/run.mjs --mode workers-ai-remote --route anthropic:claude-sonnet-5-5 --label sonnet55
```

**איך זה מגן על המפתח:**

- הבנצ'מרק קורא למודל רק דרך השרת של סביבת הבדיקות, והמפתח לא יוצא משם.
- מודל לא מוכר נדחה (`unknown_route`).
- מעל התקרה היומית: `bench_usd_cap`.

## 5. בדיקה שהכול תקין

במרכז השליטה ← ספקים:

- "מוגדר (מפתח בשרת)" מציג **כן** או **לא** בלבד. המפתח עצמו לא מוצג אף פעם.
- כל קריאה נרשמת ב-`ai_calls` בלי תוכן.
- שגיאות עוברות `redact()`, שמסתיר מחרוזות שנראות כמו מפתח (`sk-…`, `AIza…`, `Bearer …`).

## 6. החלפה וביטול

- **מפתח שדלף:**
  1. מבטלים אותו מיד בקונסולה של הספק.
  2. שומרים מפתח חדש עם `wrangler secret put`.
  3. בודקים את החיובים.
- **הפסקת ספק בלי לגעת במפתח:** מרכז השליטה ← ספקים ← לכבות. אפשר גם להסיר אותו מהניתוב.
- **עצירה מוחלטת:** "עצירת חירום של כל המודלים".
