// Which market pages to read next. Pure. Every tracked item stays in the queue: the score only changes the order, never the membership.
// score = importance x chance something changed since we last looked; an item past its deadline jumps the queue.

/** Change rate per hour (bias-reduced Poisson estimate from polls that found something new), or from sales while there are under 5 polls. */
export function changeRate({ n = 0, changed = 0, sumHours = 0, salesPerDay = 0 }) {
  if (n >= 5 && sumHours > 0) return Math.max(1e-4, -Math.log((n - changed + 0.5) / (n + 0.5)) / (sumHours / n));
  return Math.max(salesPerDay, 1) / 24;
}
/** Longest acceptable age in hours. @param {{ watch?: boolean, rule?: boolean, sold7?: number }} i */
export const maxAge = ({ watch, rule, sold7 }) => (watch || rule ? 1 : sold7 > 0 ? 6 : 24);

/**
 * @param {{ id: number, ageH?: number | null, n?: number, changed?: number, sumHours?: number, salesPerDay?: number, watch?: boolean, rule?: boolean, sold7?: number, turn?: number, vol?: number, heat?: number }[]} items
 * @returns {{ id: number, score: number, reason: string }[]} highest first; every item given is in the answer
 */
export function rank(items) {
  const rows = items.map((i) => {
    const limit = maxAge(i), never = i.ageH == null, age = never ? limit : Math.max(0, i.ageH), due = age / limit;
    if (due >= 1) return { id: i.id, score: 1e6 + due, reason: never ? "never read" : "overdue", age };
    const p = 1 - Math.exp(-changeRate(i) * age);
    const weight = 1 + (i.watch ? 3 : 0) + (i.rule ? 2 : 0) + 2 * (i.turn || 0) + (i.vol || 0) + (i.heat || 0);
    return { id: i.id, score: weight * p, reason: i.watch ? "watched" : i.rule ? "alert rule" : i.sold7 > 0 ? "selling" : "quiet", age };
  }).sort((a, b) => b.score - a.score || a.id - b.id);
  // every 10th slot takes the oldest of what is left, so nothing starves
  const oldest = [...rows].sort((a, b) => b.age - a.age || a.id - b.id), used = new Set(), out = [];
  let i = 0, j = 0;
  while (out.length < rows.length) {
    const fromOld = out.length % 10 === 9;
    let r;
    if (fromOld) { while (used.has(oldest[j].id)) j++; r = oldest[j]; } else { while (used.has(rows[i].id)) i++; r = rows[i]; }
    used.add(r.id);
    out.push({ id: r.id, score: Math.round(r.score * 1000) / 1000, reason: fromOld && r.score < 1e6 ? "oldest" : r.reason });
  }
  return out;
}
