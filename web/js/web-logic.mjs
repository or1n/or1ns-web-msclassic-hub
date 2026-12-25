// Small pure helpers of the hub pages (no DOM), tested in web-logic.test.mjs.

/** Stale-answer guard: const mine = seq.next(); await ...; if (!seq.current(mine)) return; */
export function createSeq() {
  let n = 0;
  return { next: () => ++n, current: (mine) => mine === n };
}

/** The ?sub= value for "items without a sub-category" (the tree's "(not sorted yet)"). */
export const NO_SUB = "__none";
export const matchesSub = (row, sub) => (sub === NO_SUB ? !row.sub : row.sub === sub);

/** How many items a finished job did not save: failed (list or count) plus skipped. */
export function failedCount(res) {
  const size = (v) => (Array.isArray(v) ? v.length : Number(v) || 0);
  return Math.max(size(res?.failed_count), size(res?.failed)) + size(res?.skipped);
}
