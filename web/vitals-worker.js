// Reads HP, MP and EXP off the pictures the Vitals page sends, away from the page's own thread (a scan takes a moment, a read a few milliseconds).
import { prepareFonts, scanFrame, readVitals, whiteness, findLines, parseVitals, STRICT, LOOSE } from "/formulas/vitals.mjs";

let fonts = null;
const plain = (v) => ({ hp: v.hp && { cur: v.hp.cur, max: v.hp.max, score: v.hp.score }, mp: v.mp && { cur: v.mp.cur, max: v.mp.max, score: v.mp.score }, exp: v.exp && { cur: v.exp.cur, pct: v.exp.pct, score: v.exp.score } });

onmessage = (e) => {
  const m = e.data;
  if (m.type === "init") { fonts = prepareFonts(m.fonts); postMessage({ type: "ready" }); return; }
  if (!fonts) return;
  const rgba = new Uint8ClampedArray(m.rgba), t0 = performance.now();
  if (m.type === "scan") {
    const R = m.region, region = R && R.w > 8 && R.h > 8 ? { x: R.x, y: R.y, w: R.w, h: R.h } : { x: 0, y: 0, w: m.w, h: m.h }, main = fonts.filter((q) => q.name === "mainbar-gauge" || q.name === "mainbar-exp");   // the common bar first (twice as fast); the 800 x 600 and classic bars only when it gave nothing
    let f = scanFrame(rgba, m.w, m.h, main, { region }); if (!f.vitals.hp || !f.vitals.mp || !f.vitals.exp) f = scanFrame(rgba, m.w, m.h, fonts, { region });
    postMessage({ type: "scan", id: m.id, ms: performance.now() - t0, vitals: plain(f.vitals), boxes: f.boxes, tolerance: f.tolerance, lines: f.lines.slice(0, 16).map((l) => ({ text: l.text, font: l.font, box: l.box, score: l.score })) });
  } else if (m.type === "read") {
    // boxes found the strict way and the loose way need their own kind of whiteness map
    const out = { hp: null, mp: null, exp: null };
    for (const tol of ["strict", "loose"]) {
      const part = {}; for (const k of ["hp", "mp", "exp"]) if (m.boxes[k] && (m.boxes[k].tolerance || "strict") === tol) part[k] = m.boxes[k];
      if (!Object.keys(part).length) continue;
      const P = tol === "loose" ? LOOSE : STRICT, r = readVitals(whiteness(rgba, m.w, m.h, P.lo, P.hi), m.w, m.h, part, fonts, P);
      for (const k of Object.keys(part)) out[k] = r[k];
    }
    // the EXP line is two colours (white number, green percent) and the box read can fail on it: look again, only around where it was, so the EXP never waits for a full scan
    const eb = m.boxes.exp?.box;
    if (eb && !out.exp) {
      const pad = 14, x = Math.max(0, eb.x - pad), y = Math.max(0, eb.y - pad), region = { x, y, w: Math.min(m.w - x, eb.w + pad * 2 + 40), h: Math.min(m.h - y, eb.h + pad * 2) };
      const P = m.boxes.exp.tolerance === "loose" ? LOOSE : STRICT, near = fonts.filter((q) => q.name === "mainbar-exp" || q.name === m.boxes.exp.font);
      out.exp = parseVitals(findLines(whiteness(rgba, m.w, m.h, P.lo, P.hi), m.w, m.h, near, region, P)).exp;   // one pass over the small region, not a whole scan
    }
    postMessage({ type: "read", id: m.id, ms: performance.now() - t0, vitals: plain(out) });
  }
};
