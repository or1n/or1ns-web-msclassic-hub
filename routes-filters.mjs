// Saved stat filters (ROADMAP D1, lib/saved-filters.mjs): GET /api/saved-filters?profile= and PUT /api/saved-filters { profile?, saved: [{ name, filter }] }.
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { createFilterStore, cleanProfile, MAX_FILTERS } from "./lib/saved-filters.mjs";

const store = createFilterStore();
export const filterRoutes = createRouteTable()
  .add({
    method: "GET", path: "/api/saved-filters",
    summary: "The saved stat filters of a profile (?profile=default): { v, updated_at, saved: [{ name, filter: { join, rules: [{ stat, op, value }] } }] }.",
    handler: (req, res, c) => {
      const profile = cleanProfile(c.url.searchParams.get("profile")); if (!profile) return c.send(req, res, 400, { error: "bad profile" });
      return c.send(req, res, 200, { profile, ...(c.store ?? store).read(profile) });
    },
  })
  .add({
    method: "PUT", path: "/api/saved-filters", limit: 64 * 1024,
    summary: "Replace the saved stat filters of a profile: { profile?, saved: [{ name, filter }] } (at most 50; unknown stats and operators are dropped, filters with no rules are left out).",
    body: s.object({ profile: s.optional(s.string({ max: 40 })), saved: s.array((v, p) => (v && typeof v === "object" && !Array.isArray(v) ? { ok: true, value: v } : { ok: false, error: `${p || "item"}: must be an object` }), { max: MAX_FILTERS }) }),
    handler: (req, res, c) => {
      const profile = cleanProfile(c.body.profile); if (!profile) return c.send(req, res, 400, { error: "bad profile" });
      return c.send(req, res, 200, { profile, ...(c.store ?? store).write(profile, c.body.saved) });
    },
  });
