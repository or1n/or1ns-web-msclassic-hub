// Maple Watch routes: the time a player spends on each map. Everything else Maple Watch keeps is settings (one record per profile in the
// page's synced store); only this grows over time, so it lives in the database (migration m22).
import { createRouteTable } from "../../../shared/node/route-table.mjs";
import { s } from "../../../shared/node/schema.mjs";
import { scopedProfile } from "./lib/profile-scope.mjs";   // T13: in cookie mode the profile is the request's own id, never the one the page names

const PROFILE = s.string({ min: 1, max: 40, pattern: /^[a-z0-9_-]{1,40}$/ });

export const trackerRoutes = createRouteTable()
  .add({
    method: "POST", path: "/api/watch/map-time", limit: 4096,
    summary: "Maple Watch adds the seconds spent on maps today: { profile, maps: [{ id, seconds }] } (at most 20 maps, 3600 s each).",
    body: s.object({ profile: PROFILE, maps: s.array(s.object({ id: s.int({ min: 1, max: 999999999 }), seconds: s.int({ min: 1, max: 3600 }) }), { min: 1, max: 20 }) }),
    handler: (req, res, c) => {
      const day = new Date().toISOString().slice(0, 10);
      const up = c.db.prepare("INSERT INTO mwatch_map_time (profile, map_id, day, seconds) VALUES (?, ?, ?, ?) ON CONFLICT(profile, map_id, day) DO UPDATE SET seconds = seconds + excluded.seconds");
      for (const m of c.body.maps) up.run(scopedProfile() || c.body.profile, m.id, day, m.seconds);
      return c.send(req, res, 200, { ok: true });
    },
  })
  .add({
    method: "GET", path: "/api/watch/map-time",
    summary: "Seconds per map for a profile (?profile=name&days=7, newest first, at most 200 rows).",
    handler: (req, res, c) => {
      const profile = scopedProfile() || String(c.url.searchParams.get("profile") || "default").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 40);
      const days = Math.max(1, Math.min(365, Number(c.url.searchParams.get("days")) || 7));
      const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      const rows = c.db.prepare("SELECT map_id, SUM(seconds) AS seconds FROM mwatch_map_time WHERE profile = ? AND day >= ? GROUP BY map_id ORDER BY seconds DESC LIMIT 200").all(profile, since);
      return c.send(req, res, 200, { profile, days, maps: rows.map((r) => ({ id: r.map_id, seconds: r.seconds })) });
    },
  });
