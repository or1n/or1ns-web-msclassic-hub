// Element animation as a pure function of time (docs/OVERLAY-UX.md section 9), the reference for overlay-anim-vectors.json (web renderer and MWatch must match).
//   animAt(anim, t, finishAt, iconH) -> { dx, dy, scale, alpha, done }   t in ms since the element appeared; finishAt = ms when it started to leave (or null)
// anim = { start: { kind: none|fade|slide|pop, ms }, main: { kind: none|bob|pulse|blink|shake|slide, speed, intensity 0-100 }, finish: { kind: none|fade|slide|shrink, ms } }
// Main runs from t = 0 and loops: p = t / 1000 * speed (cycles). Offsets are px (iconH = icon height in px): bob = intensity % of iconH, lifted and back
// (dy = -I/100 * iconH * (1 - cos 2 pi p) / 2); pulse scale = 1 + 0.2 * I/100 * sin(2 pi p); blink alpha = 1 for the first half of a cycle, 1 - I/100 for the second;
// shake dx = 0.1 * I/100 * iconH * sin(8 pi p); slide dx = 0.5 * I/100 * iconH * sin(2 pi p). Start u = t / ms: fade alpha u, slide dx = -(1 - u) * iconH, pop scale 0.5 + 0.5 u.
// Finish u = (t - finishAt) / ms: fade alpha 1 - u, slide dx = u * iconH, shrink scale 1 - u; done = true once u >= 1 (the element is gone).
const clamp01 = (n) => Math.min(1, Math.max(0, n)), r4 = (n) => Math.round(n * 10000) / 10000 + 0, TAU = Math.PI * 2;
export function animAt(anim, t, finishAt, iconH) {
  const a = anim ?? {}, m = a.main ?? {}, I = (m.intensity ?? 50) / 100, p = (Math.max(0, t) / 1000) * (m.speed ?? 1), H = iconH ?? 0;
  let dx = 0, dy = 0, scale = 1, alpha = 1, done = false;
  switch (m.kind) {
    case "bob": dy = -I * H * (1 - Math.cos(TAU * p)) / 2; break;
    case "pulse": scale = 1 + 0.2 * I * Math.sin(TAU * p); break;
    case "blink": alpha = p % 1 < 0.5 ? 1 : 1 - I; break;
    case "shake": dx = 0.1 * I * H * Math.sin(4 * TAU * p); break;
    case "slide": dx = 0.5 * I * H * Math.sin(TAU * p); break;
  }
  const s = a.start ?? {}, ms = s.ms ?? 0;
  if (ms > 0 && t < ms) { const u = clamp01(t / ms); if (s.kind === "fade") alpha *= u; else if (s.kind === "slide") dx += -(1 - u) * H; else if (s.kind === "pop") scale *= 0.5 + 0.5 * u; }
  if (finishAt !== null && finishAt !== undefined && t >= finishAt) {
    const f = a.finish ?? {}, u = (f.ms ?? 0) > 0 ? clamp01((t - finishAt) / f.ms) : 1;
    if (f.kind === "fade") alpha *= 1 - u; else if (f.kind === "slide") dx += u * H; else if (f.kind === "shrink") scale *= 1 - u;
    done = u >= 1 || f.kind === undefined || f.kind === "none" ? true : false;
  }
  return { dx: r4(dx), dy: r4(dy), scale: r4(scale), alpha: r4(alpha), done };
}
