// A pinned watch area is a rough box: it is widened by a share of its size on every side before it is scanned, so a tight box still finds the bars. Pure.
/** @param {{x:number,y:number,w:number,h:number}|null} a  fractions of the window  @param {number} [k] share of the size added on each side */
export function padArea(a, k = 0.5) {
  if (!a) return null;
  const x = Math.max(0, a.x - a.w * k), y = Math.max(0, a.y - a.h * k);
  return { x, y, w: Math.min(1 - x, a.w * (1 + 2 * k)), h: Math.min(1 - y, a.h * (1 + 2 * k)) };
}
