// M5: a pure 1 frame per second gate for the area-editor preview. due(t) is true when at least minMs passed since the last mark(t).
export function createThrottle(minMs = 1000) {
  let last = -Infinity;
  return {
    due: (/** @type {number} */ t) => t - last >= minMs,
    mark: (/** @type {number} */ t) => { last = t; },
    reset: () => { last = -Infinity; },
  };
}
