/* מחירי מודלים (דולר למיליון טוקנים) ו-Neurons של Workers AI.
   מקור: עמודי התמחור הרשמיים כפי שאונדקסו בנובמבר 2026 (ראו docs/AI-MODEL-BENCHMARK.md). לאמת לפני החלטה.
   משמש להערכת עלות ולתקרה יומית בדולרים לספקים חיצוניים. */
export const PRICES = {
  // Cloudflare Workers AI: 0.011$ ל-1,000 Neurons; 10,000 Neurons ביום בחינם
  'workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast': { in: 0.293, out: 2.253, neurons: [26668, 204805] },
  'workers-ai:@cf/meta/llama-4-scout-17b-16e-instruct': { in: 0.270, out: 0.850, neurons: [24545, 77273], vision: true },
  'workers-ai:@cf/mistralai/mistral-small-3.1-24b-instruct': { in: 0.351, out: 0.555, neurons: [31876, 50488], vision: true },
  'workers-ai:@cf/google/gemma-3-12b-it': { in: 0.345, out: 0.556, neurons: [31371, 50560], vision: true },
  'workers-ai:@cf/openai/gpt-oss-120b': { in: 0.350, out: 0.750, neurons: [31818, 68182] },
  'workers-ai:@cf/openai/gpt-oss-20b': { in: 0.200, out: 0.300, neurons: [18182, 27273] },
  'workers-ai:@cf/meta/llama-3.2-11b-vision-instruct': { in: 0.049, out: 0.676, neurons: [4410, 61493], vision: true },
  // Anthropic
  'anthropic:claude-opus-5-5': { in: 4.00, out: 20.00, vision: true },
  'anthropic:claude-sonnet-5-5': { in: 2.00, out: 10.00, vision: true },
  'anthropic:claude-haiku-5-5': { in: 0.10, out: 0.50, vision: true },
  // OpenAI (שמות הדגמים בעמוד התמחור השתנו לאחרונה — לאמת)
  'openai:gpt-6.2-sol': { in: 2.00, out: 10.00, vision: true },
  'openai:gpt-6.1-terra': { in: 1.00, out: 5.00, vision: true },
  'openai:gpt-6-luna': { in: 0.10, out: 0.50, vision: true },
  // Google Gemini (שכבה בתשלום; לא להשתמש בשכבה החינמית למידע בריאותי)
  'google:gemini-3.1-pro-preview': { in: 2.00, out: 12.00, vision: true },
  'google:gemini-3.8-flash': { in: 0.75, out: 3.75, vision: true },
  'google:gemini-3.1-flash-lite': { in: 0.25, out: 1.50, vision: true },
};
export const NEURON_USD = 0.011 / 1000;
export const FREE_NEURONS_PER_DAY = 10000;

export function costOf(route, inTok, outTok) {
  const p = PRICES[route];
  if (!p) return { usd: (inTok * 5 + outTok * 25) / 1e6, neurons: 0, known: false };   // לא מוכר: הערכה גבוהה בכוונה
  const usd = (inTok * p.in + outTok * p.out) / 1e6;
  const neurons = p.neurons ? (inTok * p.neurons[0] + outTok * p.neurons[1]) / 1e6 : 0;
  return { usd, neurons, known: true };
}
