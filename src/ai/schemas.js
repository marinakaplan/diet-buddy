/* סכמות לפלט מובנה (Structured Outputs) לכל משימה. נכתבות במכנה המשותף של כל הספקים:
   כל אובייקט עם additionalProperties:false, כל השדות required (ערך ריק = null), בלי min/max/oneOf.
   ארגומנטים של כלי נשלחים כמחרוזת JSON (args_json), כי לכל כלי שדות אחרים ו-strict לא מאפשר אובייקט חופשי. */
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const DOMAINS = ['why', 'routine', 'work', 'sleep', 'family', 'food', 'allergies', 'cooking', 'activity', 'history', 'challenge', 'communication', 'support'];

export function chatSchema(toolNames) {
  return {
    type: 'object', additionalProperties: false, required: ['reply', 'memory', 'propose', 'asked', 'raised', 'suspicion', 'risk'],
    properties: {
      reply: { type: 'string' },
      memory: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['category', 'content', 'certainty'], properties: { category: { type: 'string', enum: DOMAINS }, content: { type: 'string' }, certainty: { type: 'string', enum: ['likely', 'uncertain'] } } } },
      propose: nullable({ type: 'object', additionalProperties: false, required: ['tool', 'args_json'], properties: { tool: { type: 'string', enum: toolNames.length ? toolNames : ['none'] }, args_json: { type: 'string' } } }),
      asked: nullable({ type: 'string', enum: DOMAINS }),
      raised: nullable({ type: 'string', enum: ['decision_review', 'contradiction', 'commitment_check', 'question', 'hypothesis'] }),
      suspicion: nullable({ type: 'string' }),
      // סימון סיכון של המודל — שכבה שיכולה רק להחמיר (לא לבטל כלל קשיח)
      risk: { type: 'string', enum: ['none', 'distress', 'self_harm', 'medical_urgent', 'eating_concern'] },
    },
  };
}
const insight = { type: 'object', additionalProperties: false, required: ['text', 'facts'], properties: { text: { type: 'string' }, facts: { type: 'array', items: { type: 'string' } } } };
export const weeklySchema = { type: 'object', additionalProperties: false, required: ['learned', 'patterns', 'helped', 'didnt', 'change', 'focus'], properties: { learned: { type: 'array', items: insight }, patterns: { type: 'array', items: insight }, helped: { type: 'array', items: insight }, didnt: { type: 'array', items: insight }, change: { type: 'array', items: insight }, focus: nullable(insight) } };
export const visionSchema = { type: 'object', additionalProperties: false, required: ['items', 'meal', 'confidence'], properties: { items: { type: 'array', items: { type: 'string' } }, meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack', 'other'] }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] } } };
/* "מה בצלחת": רכיבים עם ודאות, שאלה אחת כשלא בטוח, קבוצות מזון לפי הקשת של משרד הבריאות, משהו טוב ורעיון אחד.
   amount/unit: הערכת כמות ביחידות בית, רק למי שהפעילה קלוריות (אחרת null). לא מוצגת כטקסט, ומחושבת מול המאגר אחרי הרישום. */
export const plateSchema = { type: 'object', additionalProperties: false, required: ['items', 'question', 'groups', 'good', 'idea', 'flag', 'meal', 'confidence'], properties: {
  items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'sure', 'amount', 'unit'], properties: { name: { type: 'string' }, sure: { type: 'boolean' },
    amount: { anyOf: [{ type: 'number' }, { type: 'null' }] }, unit: { anyOf: [{ type: 'string' }, { type: 'null' }] } } } },
  question: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  groups: { type: 'array', items: { type: 'string', enum: ['veg', 'fruit', 'whole_grains', 'starch', 'legumes', 'dairy', 'poultry_fish_eggs', 'meat', 'oils_nuts_seeds', 'sweets_snacks'] } },
  good: { type: 'string' }, idea: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  flag: { anyOf: [{ type: 'string', enum: ['not_food', 'sensitive'] }, { type: 'null' }] },
  meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack', 'other'] }, confidence: { type: 'string', enum: ['low', 'medium', 'high'] } } };
export const groupSchema = { type: 'object', additionalProperties: false, required: ['reply'], properties: { reply: { type: 'string' } } };
/* תשובה של המודל → הצעה לכלי (תומך גם בפורמט הישן args) */
export function proposalOf(p) {
  if (!p || typeof p !== 'object' || typeof p.tool !== 'string') return null;
  if (p.args && typeof p.args === 'object') return { tool: p.tool, args: p.args };
  try { return { tool: p.tool, args: JSON.parse(p.args_json || '{}') }; } catch { return null; }
}
