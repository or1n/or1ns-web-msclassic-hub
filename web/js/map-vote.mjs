// Map name stability (Overlay spec D2): turns noisy per-frame map reads into one steady current map.
//  - a majority vote over the last reads (count scales with the parse rate, 1..10 a second, so a stray misread never switches the map),
//  - hold-last-good: the current map stays while reads fail, until `holdMs` after its last supporting read,
//  - hysteresis: a new map needs more votes than the current one has in the window,
//  - fuzzy snapping of a raw title text to the known list (normalised, "<16>" channel suffix kept, edit distance with a similarity floor).
const norm = (s) => String(s || "").toLowerCase().replace(/[<>\[\]()]/g, " ").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();

/** Levenshtein distance. */
export function editDistance(a, b) {
  if (a === b) return 0; const m = a.length, n = b.length; if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}

/** The channel number of "Free Market <16>" (or "... 16"): the digits at the end, "" when none. Digits must match exactly, never fuzzily. */
export const channelOf = (s) => (/(\d+)\s*>?\s*$/.exec(String(s || "")) || [, ""])[1];

/**
 * Snaps raw title text ("Hidden Street Free Market <16>", or just "Free Market <16>") to a map of the list.
 * Returns { map, similarity } or null when nothing is above `floor` or two maps tie (an ambiguous read is no read).
 */
export function snapMapName(text, maps, floor = 0.85) {
  const t = norm(text); if (!t) return null; const ch = channelOf(text);
  let best = null, second = 0;
  for (const m of maps) {
    if (ch !== channelOf(m.name)) continue;                                   // the channel is a number: it must be exact
    const full = norm(`${m.street || ""} ${m.name}`), short = norm(m.name);
    const sim = Math.max(...[full, short].map((c) => 1 - editDistance(t, c) / Math.max(t.length, c.length)));
    if (!best || sim > best.similarity) { second = best ? best.similarity : 0; best = { map: m, similarity: sim }; } else if (sim > second) second = sim;
  }
  return best && best.similarity >= floor && best.similarity - second >= 0.02 ? best : null;
}

/**
 * @param {{ size?: number, holdMs?: number, floor?: number, maps?: { id: number, name: string, street?: string }[] }} [o]
 * push(read, now): read = { id, name, street, confidence } | { text, confidence } | null. Returns the state after the read.
 */
export function createMapVote({ size = 7, holdMs = 20_000, floor = 0.7, maps = [] } = {}) {
  /** @type {{ id: number, name: string, street: string, conf: number, at: number }[]} */ let ring = [];
  /** @type {null | { id: number, name: string, street: string, confidence: number, at: number }} */ let current = null;
  const st = { reads: 0, misses: 0, held: false };
  const resolve = (r) => {
    if (!r) return null;
    let { id, name, street, confidence } = r;
    if (id == null && r.text) { const s = snapMapName(r.text, maps); if (!s) return null; ({ id, name, street = "" } = s.map); confidence = Math.min(confidence ?? 1, s.similarity); }
    return id != null && (confidence ?? 0) >= floor ? { id, name, street: street || "", conf: confidence } : null;
  };
  return {
    get current() { return current; },
    get stats() { return { ...st, size, held: st.held }; },
    /** The parse rate changed: about 3 s of reads, 5 at the least. */
    setRate(fps) { size = Math.max(5, Math.min(30, Math.ceil(3 * (+fps || 1)))); ring = ring.slice(-size); },
    push(read, now = Date.now()) {
      st.reads++; const r = resolve(read); if (!r) st.misses++;
      ring.push(r ? { ...r, at: now } : { id: -1, name: "", street: "", conf: 0, at: now }); if (ring.length > size) ring.shift();
      const tally = new Map(); for (const e of ring) if (e.id >= 0) { const t = tally.get(e.id) || { n: 0, c: 0, e }; t.n++; t.c += e.conf; t.e = e; tally.set(e.id, t); }
      let lead = null; for (const t of tally.values()) if (!lead || t.n > lead.n || (t.n === lead.n && t.c > lead.c)) lead = t;
      const need = current ? Math.max(2, Math.ceil(size * 0.4)) : 2, have = current ? (tally.get(current.id)?.n || 0) : 0;
      let changed = false;
      if (lead && lead.n >= need && (!current || (lead.e.id !== current.id && lead.n > have))) { current = { id: lead.e.id, name: lead.e.name, street: lead.e.street, confidence: lead.c / lead.n, at: now }; changed = true; }
      else if (current && have) { const t = tally.get(current.id); current = { ...current, confidence: t.c / t.n, at: ring.findLast((e) => e.id === current?.id)?.at ?? current.at }; }
      st.held = !!current && now - current.at > 0 && have === 0;
      if (current && now - current.at > holdMs) { current = null; st.held = false; changed = true; }
      return { current, changed, held: st.held };
    },
    /** The known map list, for snapping raw title text. */
    setMaps(list) { maps = list || []; },
    reset() { ring = []; current = null; st.held = false; },
  };
}
