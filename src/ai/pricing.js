/* מודלים, מחירים (דולר למיליון טוקנים) ואפשרויות לכל מסלול. אומת ב-27.11.2026:
   verified: 'read' — נקרא ישירות בעמוד הרשמי (כל המחירים כאן אומתו ב-27.11.2026; מקורות: docs/PROVIDER-VERIFICATION.md)
   reasoning: האם מודל חושב (צריך תקציב פלט גדול יותר). effort: ברירת המחדל שנשלחת בשיחה. maxOut: תקציב פלט לשיחה.
   מקורות: docs/MODEL-EVALUATION-MATRIX.md */
export const PRICES = {
  // Cloudflare Workers AI — 0.011$ ל-1,000 Neurons, 10,000 ביום בחינם. בלי שמירת קלט/פלט ובלי אימון (developers.cloudflare.com/workers-ai/platform/data-usage, נקרא 27.11.2026)
  'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast': { in: 0.293, out: 2.253, neurons: [26668, 204805], verified: 'read', native: 'json_object' },
  'workers-ai:@cf/meta/llama-4-scout-17b-16e-instruct': { in: 0.270, out: 0.850, neurons: [24545, 77273], vision: true, verified: 'read' },
  'workers-ai:@cf/mistralai/mistral-small-3.1-24b-instruct': { in: 0.351, out: 0.555, neurons: [31876, 50488], vision: true, verified: 'read' },
  'workers-ai:@cf/openai/gpt-oss-120b': { in: 0.350, out: 0.750, neurons: [31818, 68182], reasoning: true, maxOut: 4000, verified: 'read' },
  'workers-ai:@cf/meta/llama-3.2-11b-vision-instruct': { in: 0.049, out: 0.676, neurons: [4410, 61493], vision: true, verified: 'read' },
  // Anthropic (platform.claude.com/docs pricing + models, נקרא 27.11.2026). שמירה: עד 30 יום (privacy.claude.com); לא לאימון. Fable 5.2 = Covered Model, 30 יום חובה
  'anthropic:claude-fable-5-2': { in: 8.00, out: 40.00, cacheRead: 0.20, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema' },
  'anthropic:claude-opus-5-5': { in: 4.00, out: 20.00, cacheRead: 0.20, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema' },
  'anthropic:claude-sonnet-5-5': { in: 2.00, out: 10.00, cacheRead: 0.10, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema' },
  'anthropic:claude-haiku-5-5': { in: 0.10, out: 0.50, cacheRead: 0.01, vision: true, reasoning: true, effort: 'low', maxOut: 3000, verified: 'read', native: 'json_schema', note: 'מעל 100K טוקנים בבקשה: 0.50$/2.50$' },
  // OpenAI (developers.openai.com/api/docs, נקרא 27.11.2026). Chat Completions: store=false כברירת מחדל; ניטור שימוש לרעה עד 30 יום; לא לאימון. מעל 272K טוקנים: מחיר כפול
  'openai:gpt-6.2-astra': { in: 8.00, out: 40.00, cacheRead: 0.40, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema' },
  'openai:gpt-6.2-sol': { in: 2.00, out: 10.00, cacheRead: 0.10, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema', note: '1$/5$ הוא מחיר Batch' },
  'openai:gpt-6.1-terra': { in: 1.00, out: 5.00, cacheRead: 0.05, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema' },
  'openai:gpt-6-luna': { in: 0.10, out: 0.50, cacheRead: 0.01, vision: true, reasoning: true, effort: 'low', maxOut: 3000, verified: 'read', native: 'json_schema' },
  // Google Gemini Developer API, שכבה בתשלום בלבד (aistudio.google.com/docs, נקרא 27.11.2026). בשכבה בתשלום — לא לשיפור מוצרים; שמירה לזיהוי שימוש לרעה 55 יום. השכבה החינמית אסורה למידע אמיתי
  'google:gemini-4-carbon': { in: 4.00, out: 20.00, cacheRead: 0.20, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema', note: 'המודל החזק ביותר של Google; 2$/10$ עד 30.11.2026' },
  'google:gemini-4-argon': { in: 4.00, out: 20.00, cacheRead: 0.20, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema', note: '2$/10$ עד 30.11.2026, אחר כך 4$/20$' },
  'google:gemini-3.8-flash': { in: 1.50, out: 7.50, cacheRead: 0.15, vision: true, reasoning: true, effort: 'low', maxOut: 4000, verified: 'read', native: 'json_schema', note: '0.75$/3.75$ עד 31.12.2026' },
  'google:gemini-3.5-flash-lite': { in: 0.30, out: 2.50, cacheRead: 0.03, vision: true, reasoning: true, effort: 'low', maxOut: 3000, verified: 'read', native: 'json_schema' },
};
export const NEURON_USD = 0.011 / 1000;
export const FREE_NEURONS_PER_DAY = 10000;
export const optionsOf = (route) => PRICES[route] || {};

export function costOf(route, inTok, outTok) {
  const p = PRICES[route];
  if (!p) return { usd: (inTok * 5 + outTok * 25) / 1e6, neurons: 0, known: false };   // לא מוכר: הערכה גבוהה בכוונה
  const usd = (inTok * p.in + outTok * p.out) / 1e6;
  const neurons = p.neurons ? (inTok * p.neurons[0] + outTok * p.neurons[1]) / 1e6 : 0;
  return { usd, neurons, known: true };
}
