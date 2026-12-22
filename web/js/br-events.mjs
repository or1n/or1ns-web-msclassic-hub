// Maple Watch reader: events, picker and sharing (split from buff-reader.mjs).
import "./br-ui.mjs";
import { html, nothing, fresh } from "/shared/js/view.mjs";
import { itemIcon } from "/shared/js/item-icon.mjs";
import { buffSeconds, fmtSeconds as fmtS } from "/shared/js/skill-build.mjs";
import { shareBus } from "/hub/js/watch-bus.mjs";
import { $, AREA, AREA_DEFAULT, COUNT_DEFAULT, FR, ICON, ICON_PX, SW, banner, dragFrom, drawFull, endAlert, frameGrey, frameH, frameW, loop, outlineBox, patchAt, preset, prev, readFrames, save, setArea, setIconPx, set_FR, set_dragFrom, set_frameGrey, set_loop, set_stream, set_useProc, state, stopNags, stream, takeArea, useProc, video } from "./br-core.mjs";
import { armRecording, cfgOf, drawReview, fixIcon, postJson, rec, recCfg, refFromIcon, review, rvOddOnes, rvRepeats, rvSync, rvTrim, saveRecCfg, saveReview, set_recCfg, set_review, stopRecording } from "./br-record.mjs";
import { onFps } from "/hub/js/parse-rate-store.mjs";
import { periodMs } from "/formulas/parse-rate.mjs";
import { NH, NW, TICK_MS, TPL, pos, sessionOf, set_was, was } from "./br-match.mjs";
import { set_shareAt, tick } from "./br-match2.mjs";
import { SIZES, castAt, castPick, pendingCast, sizeKey, testIcon, useSize } from "./br-digits.mjs";
import { SKB, bgTimer, drawAll, drawBuffs, drawSkills, openSet, recast, resetWatch } from "./br-ui.mjs";
// the buff look follows the parse rate (1 to 10 a second; TICK_MS is the fallback): a new rate restarts the watch loop at once while sharing
let tickMs = TICK_MS;
onFps((fps) => { tickMs = periodMs(fps); if (loop) { bgTimer.stop(loop); set_loop(bgTimer.every(tick, tickMs)); } });

let pendingLearn = null;
$("slots").addEventListener("change", (e) => {
  const on = /** @type {any} */ (e.target).dataset.on;
  if (on != null) { const b = preset().buffs[on]; b.off = !/** @type {any} */ (e.target).checked; save(); endAlert(on); was[on] = false; pos[on] = null; drawBuffs(); return; }
  const f = /** @type {any} */ (e.target).dataset.f;
  if (f) { const b = preset().buffs[/** @type {any} */ (e.target).dataset.i]; b[f] = /** @type {any} */ (e.target).type === "range" || f === "alertStop" ? Number(/** @type {any} */ (e.target).value) : /** @type {any} */ (e.target).value; save(); drawBuffs(); return; }
  const lv = /** @type {any} */ (e.target).dataset.lvl;
  if (lv != null) { const b = preset().buffs[lv], t = durTable(b); b.lvl = Number(/** @type {any} */ (e.target).value); if (t) { b.duration = t[b.lvl - 1]; b.liveDur = b.duration; } if (SKB) { const p = preset(); p.skills = { ...(p.skills || {}), [b.name]: b.lvl }; } save(); resetWatch(); drawBuffs(); if (SKB) drawSkills(); return; }
  const i = /** @type {any} */ (e.target).dataset.count; if (i == null) return;
  preset().buffs[i].countAt = Number(/** @type {any} */ (e.target).value); save();
});
$("slots").addEventListener("input", (e) => {
  if (/** @type {any} */ (e.target).dataset.f === "alertStop") { const v = Number(/** @type {any} */ (e.target).value); e.target.nextElementSibling.textContent = v ? v + " s" : "off (until it is back)"; }
});
$("slots").addEventListener("keydown", (e) => {
  const i = /** @type {any} */ (e.target).dataset.hk; if (i == null || e.key === "Tab") return;
  e.preventDefault(); const b = preset().buffs[i];
  b.hotkey = e.key === "Escape" || e.key === "Backspace" ? "" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  save(); drawBuffs(); /** @type {any} */ (document).querySelector(`[data-hk="${i}"]`)?.focus();
});
$("slots").addEventListener("click", (e) => {
  const t = /** @type {any} */ (e.target).closest("[data-tg]");
  if (t) { const b = preset().buffs[t.dataset.i], k = t.dataset.tg; b[k] = !(cfgOf(b)[{ soundOn: "sound", voiceOn: "voice", visualOn: "visual" }[k]]); save(); drawBuffs(); return; }
  const g = /** @type {any} */ (e.target).closest("[data-set]");
  if (g) { const i = Number(g.dataset.set); openSet.has(i) ? openSet.delete(i) : openSet.add(i); drawBuffs(); return; }
  const fo = /** @type {any} */ (e.target).closest("[data-folder]");
  if (fo) { sessionOf(preset().buffs[fo.dataset.folder]).then((ses) => postJson("/api/mwatch/open", { session: ses || "" })); return; }
  const ca = /** @type {any} */ (e.target).closest("[data-cast]"); if (ca) { castPick(Number(ca.dataset.cast)); return; }
  const te = /** @type {any} */ (e.target).closest("[data-test]"); if (te) { testIcon(Number(te.dataset.test)); return; }
  const tr = /** @type {any} */ (e.target).closest("[data-try]");
  if (tr) { const i = Number(tr.dataset.try), b = preset().buffs[i]; recast(b.name, i); setTimeout(() => endAlert(i), 4000); return; }
  const r = /** @type {any} */ (e.target).closest("[data-rec]");
  if (r) {
    if (rec && rec.i === Number(r.dataset.rec)) { stopRecording(); return; }
    if (rec) { banner(`Already recording ${preset().buffs[rec.i].name}: one buff at a time`); return; }
    if (review && !confirm("Drop the recording that is waiting for review? Its pictures stay in the folder.")) return;
    set_review(null); drawReview();
    openRecDlg(Number(r.dataset.rec)); return;
  }
  const d = /** @type {any} */ (e.target).closest("[data-del]"); if (d) { preset().buffs.splice(Number(d.dataset.del), 1); resetWatch(); save(); drawBuffs(); return; }
  const b = /** @type {any} */ (e.target).closest("[data-learn]"); if (!b) return;
  if (!stream) { banner("Share the MapleStory window first"); return; }
  pendingLearn = Number(b.dataset.learn); banner(`Now click the ${preset().buffs[pendingLearn].name} icon in the preview`);
});
// watched area: drag on the full view, or type the numbers
{
  const full = $("full"), at = (e) => { const r = full.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  full.addEventListener("pointerdown", (e) => { full.setPointerCapture(e.pointerId); const p = at(e); set_dragFrom({ ...p, now: { x: p.x, y: p.y, w: 0, h: 0 } }); });
  full.addEventListener("pointermove", (e) => { if (!dragFrom) return; const p = at(e); dragFrom.now = { x: Math.min(p.x, dragFrom.x), y: Math.min(p.y, dragFrom.y), w: Math.abs(p.x - dragFrom.x), h: Math.abs(p.y - dragFrom.y) }; drawFull(); });
  full.addEventListener("pointerup", () => { if (!dragFrom) return; const a = dragFrom.now; set_dragFrom(null); if (a.w > .02 && a.h > .02) setArea(a); else drawFull(); });
  for (const k of ["areaX", "areaY", "areaW", "areaH"]) $(k).addEventListener("change", () => setArea({ x: $("areaX").value / 100, y: $("areaY").value / 100, w: $("areaW").value / 100, h: $("areaH").value / 100 }));
  $("areaReset").addEventListener("click", () => setArea({ ...AREA_DEFAULT }));
  // anchor + size in % from that corner
  const anchorApply = () => {
    const a = $("areaAnchor").value, w = $("anchorW").value / 100, h = $("anchorH").value / 100; if (!(w > 0 && h > 0)) return;
    setArea({ x: a[1] === "r" ? 1 - w : 0, y: a[0] === "b" ? 1 - h : 0, w, h });
  };
  for (const k of ["areaAnchor", "anchorW", "anchorH"]) $(k).addEventListener("change", anchorApply);
  $("iconPx").value = ICON_PX; $("iconPx").addEventListener("change", () => setIconPx(Number($("iconPx").value) || ICON));
  $("anchorW").value = Math.round(AREA.w * 1000) / 10; $("anchorH").value = Math.round(AREA.h * 1000) / 10;
  // arrow keys on the picture: move, Shift = resize, Alt = bigger steps
  full.tabIndex = 0;
  full.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); const s = (e.altKey ? 5 : 1) * .005;
    if (e.shiftKey) setArea({ ...AREA, w: AREA.w + d[0] * s, h: AREA.h + d[1] * s });
    else setArea({ ...AREA, x: AREA.x + d[0] * s, y: AREA.y + d[1] * s });
  });
  $("areaBox").addEventListener("toggle", drawFull);
  setInterval(() => { if (!dragFrom && !document.hidden) drawFull(); }, 1000);   // one frame a second, full resolution
  setArea(AREA);
}
// review of a recording: tick/untick frames, then save or discard
$("reviewGrid").addEventListener("change", (e) => { const k = /** @type {any} */ (e.target).dataset.rv; if (k == null || !review) return; review.frames[k].keep = /** @type {any} */ (e.target).checked; drawReview(); });
$("rvAll").addEventListener("click", () => { if (!review) return; review.frames.forEach((f) => f.keep = true); drawReview(); });
$("rvMatch").addEventListener("click", () => { if (!review) return; review.frames.forEach((f) => f.keep = f.match); drawReview(); });
$("rvSave").addEventListener("click", () => { if (review) saveReview(); });
/** @type {[string, () => void][]} */
const REVIEW_BUTTONS = [["rvTrim", rvTrim], ["rvRepeats", rvRepeats], ["rvOdd", rvOddOnes]];
for (const [id, fn] of REVIEW_BUTTONS) $(id).addEventListener("click", () => { if (review) { fn(); drawReview(); } });
$("rvSync").addEventListener("click", async () => { if (review) { await rvSync(); drawReview(); } });
$("rvOpen").addEventListener("click", () => postJson("/api/mwatch/open", { session: review?.session || "" }));
$("recOpenAll").addEventListener("click", () => postJson("/api/mwatch/open", { session: "" }));
// Record dialog: the buff's own settings, then start
let dlgI = null;
function openRecDlg(i) {
  const b = preset().buffs[i], c = cfgOf(b); dlgI = i;
  $("recDlgHead").textContent = `Record ${b.name}`;
  $("recHk").textContent = c.key ? `Starts when you press ${c.key === " " ? "Space" : c.key} in the game (or here), then cast the buff.` : "No hotkey set: starts at once. Set one in the buff's settings (⚙).";
  $("recSecs").value = c.secs; $("recEvery").value = c.every;
  $("recDlg").showModal();
}
$("recDlg").addEventListener("close", () => {
  const b = preset().buffs[dlgI]; if (!b) return;
  b.recSecs = Math.min(3600, Math.max(5, Number($("recSecs").value) || 240));
  b.recEvery = Math.min(5000, Math.max(100, Number($("recEvery").value) || 1000));
  set_recCfg({ ...recCfg, secs: b.recSecs, every: b.recEvery }); saveRecCfg();   // the default for the next new buff
  save();
  if ($("recDlg").returnValue === "go") { if (!stream) banner("Saved. Share the MapleStory window, then press Record again to start."); else armRecording(dlgI); }
  drawBuffs();
});
$("tplDlg").addEventListener("close", () => {
  if ($("tplDlg").returnValue !== "save") return;
  const b = preset().buffs[$("tplDlg").dataset.i], tp = TPL[b.name]; if (!tp) return;
  b.frameLeft = b.frameLeft || {};
  document.querySelectorAll("[data-tpl]").forEach((el) => { const t = tp[/** @type {any} */ (el).dataset.tpl]; const v = Number(/** @type {any} */ (el).value); if (Math.round(t.left) !== v) { b.frameLeft[t.f] = v; t.left = v; } });
  save(); banner(`${b.name}: frame times saved`);
});
$("rvDrop").addEventListener("click", () => { set_review(null); drawReview(); });
$("review").addEventListener("cancel", (e) => { e.preventDefault(); });   // Esc does not lose a recording: Save or Discard
// learning: click the icon in the preview; its 24x24 picture is kept
prev.addEventListener("click", (e) => {
  if (pendingCast != null) { const r = prev.getBoundingClientRect(); castAt(Math.round((e.clientX - r.left) * NW / r.width), Math.round((e.clientY - r.top) * NH / r.height)); return; }
  if (pendingLearn == null || !frameGrey) return;
  const r = prev.getBoundingClientRect();
  let cx = Math.round((e.clientX - r.left) * prev.width / r.width), cy = Math.round((e.clientY - r.top) * prev.height / r.height);
  // measure the icon by its dark outline around the click; if the size differs, rescale and take the picture again
  const box = outlineBox(cx, cy);
  if (box && Math.abs(box.size - ICON) > 2) {
    const old = ICON_PX; setIconPx(ICON_PX * box.size / ICON); takeArea();
    const f = old / ICON_PX; cx = Math.round(box.cx * f); cy = Math.round(box.cy * f);
    banner(`Icon size measured: ${ICON_PX} px. Learn your other buffs again at this size.`);
  } else if (box) { cx = box.cx; cy = box.cy; }
  const x = Math.min(frameW - ICON, Math.max(0, Math.round(cx - ICON / 2))), y = Math.min(frameH - ICON, Math.max(0, Math.round(cy - ICON / 2)));
  const b = preset().buffs[pendingLearn];
  b.ref = Array.from(patchAt(x, y)); banner(`Learned ${b.name}`); pendingLearn = null; set_was({}); save(); drawBuffs();
});

// ---- picker: active buff skills and potions/food from the hub's catalogs ----
let SKILLS = [], ITEMS = [];
var SKILLDUR = {};   // var: pushState may ask for a duration before this module has run
// seconds per skill level, keyed by the meowdb page path "job/skill" (data/knowledge/skill-durations.json)
const durKeyOf = (s) => String(s?.source_url || "").split("/skills/")[1] || "";
export function durTable(b) { return (b?.durKey && SKILLDUR?.[b.durKey]) || null; }
// the real length of a buff: the skill's own table at the level set for it (Haste level 4), an item's known length (a 10-minute
// potion), else what its recording measured
export function realDur(b) { const t = durTable(b); if (t && b.lvl && t[b.lvl - 1]) return t[b.lvl - 1]; return b.known || b.duration || 0; }
export const fmtDur = (sec) => (sec >= 60 ? Math.floor(sec / 60) + " min" + (sec % 60 ? " " + (sec % 60) + " s" : "") : sec + " s");
async function loadLists() {
  try { SKILLDUR = (await (await fetch("/data/knowledge/skill-durations.json")).json()).skills || {}; } catch {}
  try { const j = await (await fetch("/api/skills")).json(); SKILLS = Array.isArray(j.skills) ? j.skills : []; } catch {}
  try { const j = await (await fetch("/api/buffs")).json(); ITEMS = (j.buffs || []).filter((x) => x.duration_min > 0); } catch {}
  // every buff gets its clean icon from the files (by name), not the recorded one
  let fixed = 0;
  for (const p of state.presets) for (const b of p.buffs) if (!b.icon) { const hit = SKILLS.find((s) => s.name === b.name) || ITEMS.find((s) => s.name === b.name); const u = hit?.icon_url; if (u) { b.icon = u; b.iconId = hit.id ?? hit.skill_id ?? null; fixed++; } }
  // known lengths: a skill from its level, a potion from its fixed duration
  for (const p of state.presets) for (const b of p.buffs) {
    if (!b.durKey && b.src !== "item") { const s = SKILLS.find((x) => x.name === b.name && SKILLDUR[durKeyOf(x)]); if (s) { b.durKey = durKeyOf(s); fixed++; } }
    if (b.src === "item" && !b.known) { const it = ITEMS.find((x) => unent(x.name) === b.name); if (it) { b.known = it.duration_min * 60; if (!b.duration) b.duration = b.known; fixed++; } }
    // no level yet: the level whose length is nearest the recorded one, else the max level
    const t = durTable(b); if (t && (!b.lvl || b.lvlGuess)) { const near = b.duration ? t.reduce((k, d, j) => (d && Math.abs(d - b.duration) < Math.abs((t[k] || 0) - b.duration) ? j : k), 0) : t.length - 1; if (b.lvl !== near + 1) { b.lvl = near + 1; fixed++; } if (!b.duration) b.duration = t[near]; delete b.lvlGuess; }
  }
  if (fixed) save();
  drawBuffs();
}
// Attack skills hit monsters or enemies: never listed.
const ATTACK_RE = /\b(hurls?|fires?|strikes?|summons?|steal|monsters?|enemy|enemies)\b/i;
// Passive skills and procs: never listed.
const PASSIVE_RE = /(chance|when (landing|using|you)|Final Attack|passive|always)/i;
// Active, timed buffs you cast yourself.
function isBuffSkill(s) {
  if (!s || !s.name) return false;
  if (/^(Dark Sight|Nimble Feet)$/i.test(s.name)) return true;   // timed buffs whose text does not say so
  const d = s.description || "";
  if (ATTACK_RE.test(d) || PASSIVE_RE.test(d) || PASSIVE_RE.test(s.name)) return false;
  return !!s.duration || /temporar|for (a )?(certain |set )?(duration|time)|self-only|party/i.test(d);
}
let CANDS = [];
// Every job also has the skills of the jobs before it: an Assassin has Beginner, Thief (Rogue) and Assassin skills.
const JOB_PARENT = {
  Warrior: "Beginner", Fighter: "Warrior", Crusader: "Fighter", Page: "Warrior", "White Knight": "Page", Spearman: "Warrior", "Dragon Knight": "Spearman",
  Magician: "Beginner", "F/P Wizard": "Magician", "F/P Mage": "F/P Wizard", "I/L Wizard": "Magician", "I/L Mage": "I/L Wizard", Cleric: "Magician", Priest: "Cleric",
  Bowman: "Beginner", Hunter: "Bowman", Ranger: "Hunter", Crossbowman: "Bowman", Sniper: "Crossbowman",
  Thief: "Beginner", Assassin: "Thief", Hermit: "Assassin", Bandit: "Thief", "Chief Bandit": "Bandit",
};
const JOB_ALIAS = { rogue: "Thief", "fire/poison wizard": "F/P Wizard", "ice/lightning wizard": "I/L Wizard", "fire/poison mage": "F/P Mage", "ice/lightning mage": "I/L Mage", crossbow: "Crossbowman", archer: "Bowman", mage: "Magician" };
function jobLine(job) {
  if (!job) return null;
  const all = Object.keys(JOB_PARENT).concat("Beginner");
  let j = all.find((x) => x.toLowerCase() === job.toLowerCase()) || JOB_ALIAS[job.toLowerCase()]; if (!j) return null;
  const line = new Set(); for (; j; j = JOB_PARENT[j]) line.add(j); return line;
}
// Potions and food, grouped by their kind from meowdb / cozy.markets. Buffs you cannot use yourself get their own group.
const NOT_SELF = /EXP Coupon|^Cider$|Inkwell's Blessing|GM's Blessing/i;
const unent = (s) => String(s ?? "").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const itemGroup = (i) => NOT_SELF.test(unent(i.name)) ? "Given by events or GMs (cannot be used yourself)" : (i.subtype || i.category || "Other");
const CLASS_OF = (job) => { let j = job; while (j && JOB_PARENT[j] && JOB_PARENT[j] !== "Beginner") j = JOB_PARENT[j]; return j || ""; };
const RANK_ORDER = ["Beginner", "1st Job", "2nd Job", "3rd Job", "4th Job"];
export function drawCands() {
  const kind = $("pkind").value, q = $("pq").value.trim().toLowerCase();
  const prev = $("pjobf").value, wasKind = $("pjobf").dataset.kind;
  let list;
  if (kind === "item") {
    const groups = [...new Set(ITEMS.map(itemGroup))].sort((a, b) => (a.startsWith("Given") ? 1 : 0) - (b.startsWith("Given") ? 1 : 0) || a.localeCompare(b));
    const cur = wasKind === "item" ? prev : "";
    fresh(html`<option value="">All groups</option>${groups.map((g) => html`<option value=${g} ?selected=${g === cur}>${g}</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Group"); $("pjobf").dataset.kind = "item";
    const g = $("pjobf").value;
    list = ITEMS.filter((i) => (!g || itemGroup(i) === g) && (!q || unent(i.name).toLowerCase().includes(q)))
      .sort((a, b) => itemGroup(a).localeCompare(itemGroup(b)) || unent(a.name).localeCompare(unent(b.name)))
      .map((i) => ({ name: unent(i.name), icon: fixIcon(unent(i.name), i.icon_url), group: itemGroup(i), note: fmtDur(i.duration_min * 60), known: i.duration_min * 60 }));
  } else if (SKB) {
    const cur = wasKind === "skill-line" ? prev : "";
    fresh(html`<option value="">${SKB.line.join(", ")}</option>${SKB.line.map((j) => html`<option value=${j} ?selected=${j === cur}>${j} only</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Job"); $("pjobf").dataset.kind = "skill-line";
    const sel = $("pjobf").value, lv = preset().skills || {};
    list = SKB.jobs.filter((j) => !sel || j.job === sel).flatMap((j) => j.skills.filter((s) => s.buff && (!q || s.name.toLowerCase().includes(q))).map((s) => {
      const L = Number(lv[s.name]) || 0, sec = buffSeconds(s, L);
      return { name: s.name, icon: s.icon, durKey: s.durations ? s.durKey : null, lvl: L, known: null, skillSec: sec, group: j.job, note: L ? `Lv ${L}${sec ? " · " + fmtS(sec) : ""}` : "not learned (0 SP)" };
    }));
  } else {
    const presetJob = jobLine(preset().job) ? preset().job : "";
    const cur = wasKind === "skill" ? prev : (presetJob ? "@preset" : "");
    fresh(html`${presetJob ? html`<option value="@preset" ?selected=${cur === "@preset"}>${presetJob} and earlier jobs</option>` : nothing}<option value="" ?selected=${cur === ""}>All job types</option>${["Warrior", "Magician", "Bowman", "Thief"].map((j) => html`<option value=${j} ?selected=${j === cur}>${j}</option>`)}`, $("pjobf"));
    $("pjobf").setAttribute("aria-label", "Job type"); $("pjobf").dataset.kind = "skill";
    const sel = $("pjobf").value, line = sel === "@preset" ? jobLine(presetJob) : null;
    const seen = new Set();
    // a skill counts as a buff when its level table gives a length, or its text says it is timed
    const isBuff = (s) => !!SKILLDUR[durKeyOf(s)] || isBuffSkill(s);
    list = SKILLS.filter(isBuff).filter((s) => (line ? line.has(s.job) : !sel || s.job === "Beginner" || CLASS_OF(s.job) === sel) && (!q || s.name.toLowerCase().includes(q)))
      .filter((s) => { const k = s.name + "|" + s.job; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => RANK_ORDER.indexOf(a.job === "Beginner" ? "Beginner" : a.rank) - RANK_ORDER.indexOf(b.job === "Beginner" ? "Beginner" : b.rank) || (a.job || "").localeCompare(b.job || "") || a.name.localeCompare(b.name))
      .map((s) => { const t = SKILLDUR[durKeyOf(s)]; return { name: s.name, icon: s.icon_url, durKey: t ? durKeyOf(s) : null, group: s.job === "Beginner" ? "Beginner" : (s.rank || "Other") + (sel && sel !== "@preset" ? "" : " · " + CLASS_OF(s.job)), note: (s.job || "") + (t ? " · up to " + fmtDur(Math.max(...t.filter(Boolean))) : "") }; });
  }
  CANDS = list.slice(0, 300);
  const have = new Set(preset().buffs.map((b) => b.name)), groups = [];
  CANDS.forEach((c, i) => { let g = groups.find((x) => x.name === c.group); if (!g) groups.push(g = { name: c.group, items: [] }); g.items.push([c, i]); });
  fresh(CANDS.length ? groups.map((g) => html`<div class="cgroup"><h4>${g.name}</h4><div class="cgrid">${g.items.map(([c, i]) => html`<label class=${"cand" + (have.has(c.name) ? " is-in" : "")} title=${have.has(c.name) ? "Already added" : "Click to pick"}><input type="checkbox" data-cand=${i} ?disabled=${have.has(c.name)}>${itemIcon({ icon: c.icon, name: c.name }, { size: 32 })}<span>${c.name}</span><small>${c.note}</small></label>`)}</div></div>`) : html`<p class="note">${SKILLS.length || ITEMS.length ? "Nothing matches." : "The skill and item lists did not load from the hub."}</p>`, $("cands"));
  $("candNote").textContent = CANDS.length + " shown";
}
["pkind", "pjobf"].forEach((id) => $(id).addEventListener("change", drawCands));
$("pq").addEventListener("input", drawCands);
$("addSel").addEventListener("click", () => {
  const p = preset(); let added = 0;
  document.querySelectorAll("[data-cand]:checked").forEach((el) => {
    const c = CANDS[Number(/** @type {any} */ (el).dataset.cand)]; if (!c || p.buffs.some((b) => b.name === c.name)) return;
    const t = c.durKey ? SKILLDUR[c.durKey] : null, lv = c.lvl || (t ? t.length : null);
    p.buffs.push({ name: c.name, icon: c.icon, ref: null, src: $("pkind").value === "item" ? "item" : "skill", countAt: COUNT_DEFAULT, durKey: c.durKey || null, lvl: lv, known: c.known || null, duration: c.known || c.skillSec || (t && lv ? t[lv - 1] : 0) }); added++; refFromIcon(p.buffs[p.buffs.length - 1]);
  });
  if (added) { save(); resetWatch(); drawBuffs(); drawCands(); }
  banner(added ? `Added ${added}. Now press Learn picture on each.` : "Tick the buffs to add first");
});

$("share").addEventListener("click", async () => {
  try {
    // the window is taken at its own size (no scaling, so icons stay sharp), 10 frames a second
    // (a buff's picture changes once a second; 10 a second sees a lost buff within 0.1 s). "Window" sharing, no audio, no cursor.
    const V = { frameRate: { ideal: 20, max: 20 }, cursor: "never", displaySurface: "window" };   // no size: the window's own pixels, never rescaled (rescaling blurs the icons)
    set_stream(await navigator.mediaDevices.getDisplayMedia({ video: V, audio: false, selfBrowserSurface: "exclude", surfaceSwitching: "include", monitorTypeSurfaces: "exclude" }));
    const track = stream.getVideoTracks()[0];
    try { track.contentHint = "detail"; await track.applyConstraints({ frameRate: V.frameRate }); } catch {}
    try { await track.applyConstraints({ frameRate: V.frameRate, resizeMode: "none" }); } catch {}
    stream.getVideoTracks().forEach((t) => t.addEventListener("ended", endShare));   // "Stop sharing" in the browser bar
    video.srcObject = stream;
    set_useProc(typeof MediaStreamTrackProcessor === "function");
    if (useProc) { readFrames(track).catch(() => { set_useProc(false); video.play().catch(() => {}); }); for (let n = 0; n < 50 && !FR; n++) await new Promise((r) => setTimeout(r, 40)); }
    if (!useProc || !FR) { set_useProc(false); await video.play(); }
    // a new capture size (window resized, or the 1366x768 cap) makes the icon another size: find it again
    if (SIZES[sizeKey()]) useSize(SIZES[sizeKey()]); else for (const b of preset().buffs) if (b.tplW && b.tplVW !== SW()) { delete b.tplW; b.tplVW = SW(); } save();
    $("share").disabled = true; $("stop").disabled = false; $("recMap").disabled = false;
    $("shareNote").textContent = "Watching. Press a Learn button, then click that icon in the preview.";
    set_shareAt(Date.now()); set_loop(bgTimer.every(tick, tickMs)); shareBus.set(stream);
  } catch { banner("Sharing was not started"); }
});
// ends the screen share completely: the capture, the video element and the watch loop
function endShare() {
  bgTimer.stop(loop); set_loop(null); stopNags();
  if (stream) stream.getTracks().forEach((t) => { t.removeEventListener("ended", endShare); t.stop(); });
  shareBus.set(null); video.pause(); video.srcObject = null; set_stream(null); set_frameGrey(null); FR?.close(); set_FR(null);
  $("share").disabled = false; $("stop").disabled = true; $("recMap").disabled = true; $("shareNote").textContent = "Sharing stopped.";
}
$("stop").addEventListener("click", endShare);
shareBus.ask.share = () => $("share").click(); shareBus.ask.stop = endShare;

// ---- tabs: Buffs shows the four buff cards; Vitals and Sessions are drawn by watch-tabs.mjs. The alert design page (text, effects, parts, animation) sits in a
// collapsed section of Buffs and loads only when it is opened, so the screen share keeps running and the first paint stays light ----
const TABS = ["watch", "vitals", "map"];
const BUFF_CARDS = ["cScreen", "cPreset", "cAdd", "cBuffs"];
function showTab(which) {
  for (const id of BUFF_CARDS) $(id).hidden = which !== "watch";
  for (const w of TABS) { const a = $("tab" + w[0].toUpperCase() + w.slice(1)); a.setAttribute("aria-selected", String(w === which)); if (w === which) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
}
for (const w of TABS) $("tab" + w[0].toUpperCase() + w.slice(1)).addEventListener("click", (e) => { e.preventDefault(); history.replaceState(null, "", "#" + w); showTab(w); });
{ const fr = $("designFrame"), det = $("designDet");
  det.addEventListener("toggle", () => { if (det.open && !fr.src) { fr.onload = () => fr.contentWindow?.postMessage({ designVisible: true }, location.origin); fr.src = "/hub/overlay.html?embed=1"; } fr.contentWindow?.postMessage({ designVisible: det.open }, location.origin); });
  addEventListener("message", (e) => { if (e.origin === location.origin && e.data?.frameHeight) fr.style.height = e.data.frameHeight + "px"; }); }
{ const w = location.hash.slice(1); if (TABS.includes(w) && w !== "watch") showTab(w); }

drawAll();
loadLists().then(drawCands);
