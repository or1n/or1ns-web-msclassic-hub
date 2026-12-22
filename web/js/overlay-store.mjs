// The Overlay page's one document (overlay v4, formulas/overlay-v4.mjs): load, edit with undo/redo, debounced autosave with the rev check.
//   const store = createOverlayStore({ onChange });  await store.load();
//   store.mutate("Move aura", (doc) => { doc.auras[0].layout.dx = 2; });   // records one undo step (same label within 800 ms = one step), saves 500 ms later
//   store.state -> { status: "loading" | "saved" | "saving" | "error" | "conflict" | "dirty", msg, at, rev }
// Saving posts the whole document with its `rev`; 409 means another tab saved first: the stored document replaces ours and the message says so.
// Shared with the server: the same validate/normalize formulas (no second copy of the rules). I/O is injected, so the store runs in node tests.
import { normalizeV4 as normalizeV3, validateV4 as validateV3 } from "../../formulas/overlay-v4.mjs";
import { createHistory } from "../../../../../shared/js/history.mjs";

/** @param {{ dry?: boolean, after?: (doc: any) => void, fetchFn?: typeof fetch, onChange?: (s: any) => void, delayMs?: number, now?: () => number, url?: string }} [o] */
export function createOverlayStore({ fetchFn = (u, o) => fetch(u, o), onChange = () => {}, delayMs = 500, now = () => Date.now(), url = "/api/overlay", after = () => {}, dry = false } = {}) {
  let doc = normalizeV3(null), timer = 0, inflight = false, again = false, lastLabel = "", lastAt = 0;
  const state = { status: "loading", msg: "Loading the overlay…", at: 0, rev: 0, loaded: false };
  const set = (status, msg) => { state.status = status; state.msg = msg; state.rev = doc.rev; if (status === "saved") state.at = now(); onChange(state); };
  const hist = createHistory({ limit: 100, get: () => doc, set: (v) => { doc = { ...v, rev: doc.rev, updated_at: doc.updated_at }; after(doc); schedule(); onChange(state); } });   // undo restores the edit, never an old rev

  async function load() {
    set("loading", "Loading the overlay…");
    try {
      const r = await fetchFn(url);
      if (!r.ok) { set("error", `Could not load (${r.status})`); return doc; }
      doc = normalizeV3(await r.json()); state.loaded = true; hist.reset(); set("saved", "Loaded");
    } catch { set("error", "The hub is not running: changes cannot be saved"); }
    return doc;
  }
  function schedule() { clearTimeout(timer); set("dirty", "Saving…"); timer = /** @type {any} */ (setTimeout)(flush, delayMs); }
  async function flush() {
    clearTimeout(timer);
    if (!state.loaded) return;
    if (inflight) { again = true; return; }
    const v = validateV3({ ...doc, v: 4 });
    if (!v.ok) { set("error", `Not saved: ${v.errors[0]}`); return; }
    if (dry) { set("saved", "Dry run: changes are not saved"); return; }
    inflight = true; set("saving", "Saving…");
    try {
      const r = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(doc) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) { if (j.current) doc = normalizeV3(j.current); hist.reset(); again = false; set("conflict", "Changed in another tab or by MWatch: reloaded the stored overlay. Make your change again."); }
      else if (!r.ok) set("error", `Not saved (${r.status}${j.error ? ": " + j.error : ""})`);
      else { doc = { ...doc, rev: j.rev ?? doc.rev, updated_at: j.updated_at ?? doc.updated_at }; set("saved", `Saved ${new Date(now()).toLocaleTimeString()}`); }
    } catch { set("error", "Not saved: the hub is not running"); }
    inflight = false;
    if (again) { again = false; schedule(); }
  }
  /** Edit a copy of the document with `fn(draft)`; the result is normalized (clamped) and kept; one undo step per label inside 800 ms. */
  function mutate(label, fn) {
    if (!state.loaded) return;
    const t = now();
    if (label !== lastLabel || t - lastAt > 800) hist.record(label);
    lastLabel = label; lastAt = t;
    const draft = structuredClone(doc); fn(draft);
    doc = normalizeV3({ ...draft, rev: doc.rev, updated_at: doc.updated_at }); doc.design = draft.design ?? doc.design; after(doc);
    schedule();
  }
  return {
    state, load, flush, mutate, get doc() { return doc; },
    undo: () => hist.undo(), redo: () => hist.redo(), history: hist,
    element: (id) => doc.elements.find((a) => a.id === id) || null,
    /** A document reload from outside (the hub says it changed); never while there are unsaved edits. */
    reloadIfClean: () => (state.status === "saved" ? load() : Promise.resolve(doc)),
  };
}
