/* מדיניות שמירה ומחיקה אוטומטית (רצה פעם ביום ב-cron). התקופות מתועדות ב-docs/privacy/RETENTION.md.
   מה שנשאר בלי הגבלת זמן: הפרופיל, החוזה, האסטרטגיה וההרגלים — עד שהמשתמשת מוחקת אותם או את החשבון. */
const DAY = 86400000;
export const RETENTION = {
  coach_messages: { days: 180, what: 'שיחות עם המאמנת' },
  meal_logs: { days: 365, what: 'יומן ארוחות' },
  coach_checkins: { days: 365, what: 'בדיקות יומיות' },
  life_events: { days: 365, what: 'רישום מהיר (שינה, מים, תנועה). ניצחונות נשמרים עד שתמחק' },
  weekly_reviews: { days: 365, what: 'סיכומים שבועיים' },
  coach_actions: { days: 180, what: 'הצעות פעולה ותיעוד שלהן' },
  coach_proactive_log: { days: 90, what: 'יומן פניות יזומות' },
  ai_calls: { days: 90, what: 'מדדי איכות של קריאות למודל (בלי תוכן)' },
  ai_user_usage: { days: 35, what: 'מונה שימוש יומי' },
  safety_events: { days: 365, what: 'אירועי בטיחות (רק מזהה כלל); הקישור למשתמשת נמחק אחרי 90 יום' },
  circle_posts: { days: 30, what: 'פוסטים שנמחקו בקבוצה (נמחקים סופית)' },
  coach_plans: { days: 30, what: 'אירועים מתוכננים שעברו' },
  voice_messages: { days: 1, what: 'תמלול שיחה קולית — רק כשאין הסכמה לשמור אותו' },
  proactive_decisions: { days: 90, what: 'החלטות של מנוע הפניות (למה נשלח/לא נשלח)' },
  open_threads: { days: 180, what: 'נושאים פתוחים שנסגרו' },
};
export async function run(env, now = Date.now()) {
  const iso = (d) => new Date(now - d * DAY).toISOString(); const date = (d) => iso(d).slice(0, 10);
  const q = [
    ['coach_messages', `delete from coach_messages where created_at < ?`, iso(180)],
    ['meal_logs', `delete from meal_logs where local_date < ?`, date(365)],
    ['coach_checkins', `delete from coach_checkins where local_date < ?`, date(365)],
    ['life_events', `delete from life_events where kind <> 'victory' and local_date < ?`, date(365)],
    ['weekly_reviews', `delete from weekly_reviews where week_start < ?`, date(365)],
    ['coach_actions', `delete from coach_actions where status <> 'proposed' and created_at < ?`, iso(180)],
    ['coach_actions_stale', `update coach_actions set status = 'expired', decided_at = ? where status = 'proposed' and created_at < ?`, new Date(now).toISOString(), iso(14)],
    ['coach_proactive_log', `delete from coach_proactive_log where local_date < ?`, date(90)],
    ['ai_calls', `delete from ai_calls where day < ?`, date(90)],
    ['ai_user_usage', `delete from ai_user_usage where day < ?`, date(35)],
    ['safety_events_unlink', `update safety_events set user_id = null where user_id is not null and created_at < ?`, iso(90)],
    ['safety_events', `delete from safety_events where created_at < ?`, iso(365)],
    ['circle_posts', `delete from circle_posts where deleted_at is not null and deleted_at < ?`, iso(30)],
    ['coach_plans', `delete from coach_plans where local_date < ?`, date(30)],
    ['voice_no_consent', `delete from coach_messages where meta like '%"voice":true%' and created_at < ? and user_id not in (select user_id from consents where kind = 'voice_transcript' and granted = 1)`, iso(1)],
    ['proactive_decisions', `delete from proactive_decisions where local_date < ?`, date(90)],
    ['open_threads', `delete from open_threads where resolved_at is not null and resolved_at < ?`, iso(180)]
  ];
  const out = {};
  for (const [name, sql, ...binds] of q) {
    try { const r = await env.DB.prepare(sql).bind(...binds).run(); out[name] = (r.meta && r.meta.changes) || 0; } catch (e) { out[name] = 'skip'; }
  }
  return out;
}
