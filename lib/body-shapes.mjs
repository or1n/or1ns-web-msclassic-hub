// C12: body validators for the write routes that read their own fields (the route table checks the shape before the handler runs).
// They are deliberately structural: the right type per known field, a cap on lists and text, unknown fields ignored. The handlers keep
// their own business checks (unknown item, wrong world) and the answers they gave before.
import { s } from "../../../../shared/node/schema.mjs";

const str = (max = 200) => s.optional(s.string({ max, trim: false }));
const reqStr = (max = 200, min = 1) => s.string({ min, max, trim: false });
const num = () => s.optional(s.number());
const bool = () => s.optional(s.bool());
const any = () => s.optional(s.any());
const list = (max) => s.optional(s.array(s.any(), { max }));
/** A JSON object whose fields are not read (a button press). */
const none = s.object({});
/** @param {(v: any, p: string) => any} f @returns {import("../../../../shared/node/schema.mjs").Rule} */
const rule = (f) => f;
/** @param {string} what */
const objectRule = (what) => rule((v, p) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${p || "body"}: ${what} must be an object` }));
const rows = (max) => s.array(objectRule("row"), { max });

export const BODY = {
  "/api/shutdown": none,
  "/api/fix-categories": none,
  "/api/game/extract": none,
  "/api/game/refused/clear": none,
  "/api/ledger/snapshot": none,
  "/api/jobs/stop": none,
  "/api/jobs/retry": none,
  "/api/mwatch/press": none,
  "/api/jobs": s.object({ kind: reqStr(60), params: any(), return_url: str(2000), created_by: str(80) }),
  "/api/jobs/report": s.object({ owner: str(80), status: str(20), progress: any(), done: num(), total: num(), result: any(), checkpoint: any() }),
  "/api/icons/meowdb-miss": s.object({ ids: s.array(s.any(), { max: 5000 }) }),
  "/api/item-detail": s.object({ id: s.number(), name: str(300), level: any(), type: str(80), subtype: str(80), game_id: any(), captured_at: str(40) }),
  "/api/item-places": s.object({ rows: rows(20000) }),
  "/api/item-stats": s.object({ items: rows(20000) }),
  "/api/items/relink": s.object({ from: s.number({ min: 1 }), to: s.number({ min: 1 }) }),
  "/api/market-snapshot": s.object({ item_id: s.number(), stats: objectRule("stats"), source: str(60) }),
  "/api/sales": s.object({ item_id: s.number(), rows: rows(100000) }),
  "/api/meso-prices": s.object({ per_1k: s.number({ min: 0 }), currency: s.string({ pattern: /^[A-Z]{3}$/ }), source: str(40), server: str(40), url: str(500) }),
  "/api/meowdb/api-capture": s.object({ json: any(), name: str(300), world: str(80) }),
  "/api/meowdb/card": s.object({ html: reqStr(4 * 1024 * 1024), url: str(2000) }),
  "/api/mesowatch/item": s.object({ id: s.optional(rule((v, p) => (typeof v === "string" || typeof v === "number" ? { ok: true, value: v } : { ok: false, error: `${p}: must be text or a number` }))), history: list(100000), rows: list(100000) }),
  "/api/mesowatch/recent": s.object({ world: str(40), rows: s.array(s.any(), { max: 5000, min: 1 }) }),
  "/api/nx-teach": s.object({ name: reqStr(300) }),
  "/api/overlay/alert": s.object({ text: str(500), clear: bool(), icon: str(400000) }),
  "/api/overlay/live": s.object({ on: bool(), design: any(), buff: str(200), key: str(40), icon: str(1000000) }),
  "/api/mwatch/play": s.object({ notes: s.optional(s.array(s.any(), { max: 16 })), say: str(120), pitch: num(), rate: num(), voice: str(120) }),
  "/api/mwatch/arm": s.object({ key: str(40), armed: bool() }),
  "/api/mwatch/command": s.object({ cmd: reqStr(20), i: s.optional(s.int({ min: 0, max: 100000 })) }),
  "/api/mwatch/sendkey": s.object({ key: reqStr(40), rule: str(80) }),
  "/api/mwatch/frame": s.object({ session: reqStr(120), file: reqStr(200), png: reqStr(7 * 1024 * 1024) }),
  "/api/mwatch/note": s.object({ session: reqStr(120), data: rule((v, p) => (v === undefined || v === null ? { ok: false, error: `${p}: required` } : { ok: true, value: v })) }),
  "/api/mwatch/open": s.object({ session: str(120) }),
  "/api/mwatch/window": s.object({ found: bool(), hwnd: num(), title: str(200), exe: str(120), w: num(), h: num() }),
  "/api/mwatch/state": s.object({ sharing: bool(), tab: any() }),
};
