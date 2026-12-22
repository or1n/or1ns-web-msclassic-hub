// The numbers and pictures the preview draws with: the owner's own preset buff for the icon and key, live HP / MP / EXP and session numbers when they are read,
// sample numbers otherwise (the preview must never be empty). Pure of the DOM except Image loading.
const SAMPLE = { hp: [8420, 10000], mp: [3100, 5200], exp: [41.7, 100] };
const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "m" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(Math.round(n)));
const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
export function presetBuffs() { try { const st = JSON.parse(localStorage.getItem("msc.mwatch.v5") || "{}"), p = (st.presets || []).find((x) => x.id === st.active) || (st.presets || [])[0]; return (p?.buffs || []).filter((b) => b.name); } catch { return []; } }
/** @param {{ reading: () => any, sessions: { snapshot: () => any }, mapRead: () => { name: string } }} deps */
/** The potion picture and key of an HP / MP alert (the profile's /api/alerts/hpmp, what MWatch reads); other elements keep the given values. */
export function gaugeValues(hpmp) {
  const imgs = new Map();
  return (el, v) => {
    const s = el.kind === "alert" ? el.trigger?.source : "", c = s === "hp" || s === "mp" ? hpmp.config()[s] : null; if (!c) return v;
    let img = c.icon ? imgs.get(c.icon) : null; if (c.icon && !img) { img = new Image(); img.src = c.icon; imgs.set(c.icon, img); }
    return { ...v, iconImg: img, key: !c.key ? "?" : c.key === " " ? "Space" : c.key };
  };
}
export function createValues(deps) {
  const imgs = new Map();
  const img = (src) => { if (!src) return null; let i = imgs.get(src); if (!i) { i = new Image(); i.crossOrigin = "anonymous"; i.src = src; imgs.set(src, i); } return i; };
  const srcOf = (b) => (b?.icon ? "/api/icon?src=" + encodeURIComponent(b.icon) : b?.full || "");
  return function values(pick = 0) {
    const bs = presetBuffs(), b = bs[pick] || bs[0], r = deps.reading() || {}, ss = deps.sessions.snapshot(), live = (v, d) => (v && v.max ? [v.cur, v.max] : d);
    const [hc, hm] = live(r.hp, SAMPLE.hp), [mc, mm] = live(r.mp, SAMPLE.mp), ep = r.exp ? Number(r.exp.pct) : SAMPLE.exp[0], run = !!ss.running;
    const iconImg = img(srcOf(b));
    return {
      buff: b?.name || "Buff", key: !b?.hotkey ? "?" : b.hotkey === " " ? "Space" : b.hotkey, iconImg, hpPct: hc / hm, mpPct: mc / mm, expPct: ep / 100,
      hpText: `${hc} / ${hm}`, mpText: `${mc} / ${mm}`, expText: `${ep.toFixed(2)}%`, perhour: run ? fmt(ss.perHour || 0) : "1.2m", eta: "0:42:10", map: deps.mapRead().name || "Hidden Street",
      buffs: (bs.length ? bs : [{}, {}, {}]).slice(0, 6).map((x, i) => ({ img: img(srcOf(x)), left: 30 + i * 17 })),
      info: { perhour: run ? fmt(ss.perHour || 0) : "1.2m", gained: run ? fmt(ss.exp || 0) : "4.8m", levelups: String(run ? 0 : 0), ttl: "0:42:10", left: "58.3%", session: run ? ss.clock || clock((ss.secs || 0) * 1000) : "0:25:12", map: deps.mapRead().name || "Hidden Street" },
    };
  };
}
