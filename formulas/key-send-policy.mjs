// Key sending policy (W3). Pure. Which key names MWatch may be asked to press, and how often. The hub applies it before it
// forwards a request to MWatch, and MWatch applies the same limits again on its side (it never trusts the hub alone).
// Nothing here sends anything. Software-injected input is visible to the game and may be filtered; this is opt-in and limited on purpose.

/** Names the page may use (the browser's KeyboardEvent.key spelling, plus a few common spellings), mapped to one canonical name. */
const ALIASES = { ctrl: "Control", control: "Control", shift: "Shift", alt: "Alt", space: "Space", " ": "Space", esc: "Escape", escape: "Escape",
  ins: "Insert", insert: "Insert", del: "Delete", delete: "Delete", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
  up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft", arrowright: "ArrowRight" };

/** The canonical key name, or null when the key may not be sent (unknown, or a key that could leave the game: Windows, Tab, Enter...). */
export function canonicalKey(name) {
  const raw = String(name ?? "");
  if (raw === " ") return "Space";
  const s = raw.trim(); if (!s) return null;
  const low = s.toLowerCase();
  if (ALIASES[low]) return ALIASES[low];
  if (/^[a-z0-9]$/.test(low)) return low.toUpperCase();
  if (/^f([1-9]|1[0-2])$/.test(low)) return "F" + low.slice(1);
  return null;
}

/**
 * A rate limiter: one minimum gap per rule and one maximum per minute for everything. Returns { ok, reason? } and records the press only when ok.
 * @param {{ perRuleMs?: number, perMinute?: number }} opt
 */
export function createLimiter({ perRuleMs = 1000, perMinute = 20 } = {}) {
  const last = new Map(); let times = [];
  return {
    allow(ruleId, now) {
      const id = String(ruleId || "");
      if (!id) return { ok: false, reason: "no rule" };
      times = times.filter((t) => now - t < 60_000);
      if (now - (last.get(id) ?? -Infinity) < perRuleMs) return { ok: false, reason: "rule cool-down" };
      if (times.length >= perMinute) return { ok: false, reason: "rate limit" };
      last.set(id, now); times.push(now);
      return { ok: true };
    },
    reset() { last.clear(); times = []; },
  };
}
