// How old a dataset is. Every import stores its time; the page shows the age in days so you know when to update.
const DAY = 24 * 60 * 60 * 1000;

// Whole days between an ISO time and now (default: now). Null if the time is not a date.
export function ageDays(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / DAY));
}

// { days, label, level } where level is "fresh" (<= 7 days), "aging" (<= 30) or "stale".
export function freshness(iso, now = Date.now()) {
  const days = ageDays(iso, now);
  if (days === null) return { days: null, label: "no import date", level: "stale" };
  const level = days <= 7 ? "fresh" : days <= 30 ? "aging" : "stale";
  return { days, label: `${days} day${days === 1 ? "" : "s"} old`, level };
}
