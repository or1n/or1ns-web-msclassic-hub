// Shortcuts (Maple Watch M13): one hub doc for every hotkey, validated here; saving pushes SSE event "hotkeys" to MWatch and the page.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { createPrefDocs, cleanProfile } from "./lib/prefs-doc.mjs";
import { ACTIONS, normaliseHotkeys, validateHotkeys } from "./formulas/hotkeys.mjs";
import { broadcast } from "./routes-data.mjs";

const DOC = "maple-watch-hotkeys";   // not in DOC_APPS: only the validated route below writes it
const store = createPrefDocs();
const prof = (v) => cleanProfile(v) || "default";
const COMBO = s.optional(s.string({ max: 40 }));

export const hotkeyRoutes = createRouteTable()
  .add({ method: "GET", path: "/api/hotkeys", summary: "Every shortcut: { keys: { reset, pause, panic }, actions: [{ id, label, def }] } (?profile=, default 'default'). Unset or invalid keys come back as the defaults.",
    handler: (req, res, c) => c.send(req, res, 200, { keys: normaliseHotkeys(store.read(prof(c.url.searchParams.get("profile")), DOC).doc), actions: ACTIONS }) })
  .add({ method: "POST", path: "/api/hotkeys", limit: 2048, summary: "Save the shortcuts { profile?, reset?, pause?, panic? } as combos like 'Ctrl+Shift+R'; known actions only, no reserved keys, no two actions on one key (400 with the reason). Pushed as SSE event hotkeys.",
    body: s.object({ profile: s.optional(s.string({ min: 1, max: 40, pattern: /^[a-z0-9_-]{1,40}$/ })), reset: COMBO, pause: COMBO, panic: COMBO }),
    handler: (req, res, c) => {
      const { profile: p, ...keys } = c.body, profile = prof(p), v = validateHotkeys(keys);
      if (!v.ok) return c.send(req, res, 400, { error: v.error });
      const r = store.write(profile, DOC, { doc: v.cfg });
      if (r.status === 200) broadcast("app", "hotkeys", { keys: v.cfg });
      return c.send(req, res, r.status, r.status === 200 ? { ok: true, keys: v.cfg } : r.body);
    } });
