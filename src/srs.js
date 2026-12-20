// Anki's SM-2 variant, mapped onto a whole section instead of a single card.
// There are no Again/Hard/Good buttons: the grade comes from how the session went.
//   any wrong answer          -> Again  (lapse, ease -20%, back to 1 day, status = weak)
//   all right, used a hint    -> Hard   (interval x1.2, ease -15%)
//   all right, no hints       -> Good   (interval x ease)
// Marking a section learned puts it into review starting tomorrow, so the first
// reviews land on roughly day 1, 3, 8, 20, ... — the 1/3/7 retest plan, continued.

export const STATUS = {
  new: { label: 'Not assessed', cls: 'st-new' },
  red: { label: 'Need to learn', cls: 'st-red' },
  weak: { label: 'Weak', cls: 'st-weak' },
  learned: { label: 'Learned', cls: 'st-learned' },
};

const START_EASE = 2.5;
const MIN_EASE = 1.3;

export function today(offsetDays = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return ymd(d);
}

export function ymd(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function daysUntil(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const a = new Date(y, m - 1, d, 12);
  const b = new Date(); b.setHours(12, 0, 0, 0);
  return Math.round((a - b) / 86400000);
}

export function isDue(sec) {
  return !!sec.card && daysUntil(sec.card.due) <= 0;
}

export function markLearned(sec) {
  sec.status = 'learned';
  if (!sec.card) {
    sec.card = { interval: 1, ease: START_EASE, reps: 0, lapses: 0, due: today(1) };
  } else if (daysUntil(sec.card.due) > 1) {
    // Manually re-marked: keep the history, but don't push the next check further out.
  } else {
    sec.card.due = today(1);
  }
}

export function setStatus(sec, status) {
  if (status === 'learned') return markLearned(sec);
  sec.status = status;
  // Weak sections that are already in rotation stay scheduled (tomorrow) so they get retested.
  if (status === 'weak' && sec.card) { sec.card.interval = 1; sec.card.due = today(1); }
  if (status === 'new' || status === 'red') sec.card = null;
}

export function gradeSession({ wrong, hinted }) {
  if (wrong > 0) return 'again';
  if (hinted > 0) return 'hard';
  return 'good';
}

// Apply a scheduled review. Returns { grade, interval, due, status }.
export function applyReview(sec, grade) {
  const c = sec.card;
  c.reps += 1;
  if (grade === 'again') {
    c.lapses += 1;
    c.ease = Math.max(MIN_EASE, c.ease - 0.2);
    c.interval = 1;
    sec.status = 'weak';
  } else if (grade === 'hard') {
    c.ease = Math.max(MIN_EASE, c.ease - 0.15);
    c.interval = Math.max(c.interval + 1, Math.round(c.interval * 1.2));
    sec.status = 'learned';
  } else {
    c.interval = Math.max(c.interval + 1, Math.round(c.interval * c.ease));
    sec.status = 'learned';
  }
  c.due = today(c.interval);
  return { grade, interval: c.interval, due: c.due, status: sec.status };
}

export function describeDue(sec) {
  if (!sec.card) return '';
  const n = daysUntil(sec.card.due);
  if (n <= 0) return 'due';
  if (n === 1) return 'tomorrow';
  if (n < 31) return `in ${n}d`;
  return `in ${Math.round(n / 30)}mo`;
}
