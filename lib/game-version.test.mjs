import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseMaintenance, parsePatchNotes, sameUpdate } from "./maintenance.mjs";
import { describeGameVersion, rebuildGameVersion } from "./game-version.mjs";

const post = (id, name, body, extra = {}) => ({ id, name, category: "maintenance", live_date: "2026-12-16T12:00:00Z", text: `MAINTENANCE\nCLASSIC\nDec 16, 2026\n${name.toUpperCase()}\n\n${body}`, ...extra });
const SCHED = (extra = "") => `[Updated December 17 at 9:39 AM PST] The maintenance has been completed and we have extended Cash Shop items in your inventory for 5 hours.\n\nMapleStory Classic World will be performing a scheduled minor patch starting on Thursday, December 17, 2026 at 5:00 AM PST (8:00 AM EST). We anticipate the maintenance to last approximately 5 hours, concluding around 10:00 AM PST (1:00 PM EST).\n\nTimes:\n\nThursday, December 17, 2026\nPST (UTC -8): 5:00 AM - 10:00 AM\nEST (UTC -5): 8:00 AM - 1:00 PM\n\nChanges and Updates:\n\nMapleStory Classic World will be updated to v.3.1.0.\n${extra}`;
const UNSCHED = `[Updated 10/30 at 4:25 PM PDT] The maintenance has been completed and we have extended Cash Shop items in your inventory for 2 hours.\n\nWe are experiencing an unexpected issue and will be taking our game servers offline for an unscheduled emergency maintenance today.\n\nThe maintenance will begin on Friday, October 30, 2026 at 3:00 PM PDT (6:00 PM EDT). We anticipate the maintenance to last approximately 2 hours, concluding around 5:00 PM PDT (8:00 PM EDT).\n\nPDT (UTC -7): 3:00 PM - 5:00 PM`;

test("scheduled game update: Pacific time to UTC, version, compensation", () => {
  const m = parseMaintenance(post(50498, "[COMPLETED] Scheduled Minor Patch - December 17, 2026", SCHED()));
  assert.equal(m.kind, "scheduled"); assert.equal(m.scope, "game"); assert.equal(m.version, "3.1.0");
  assert.equal(m.start, "2026-12-17T13:00:00.000Z"); assert.equal(m.end, "2026-12-17T18:00:00.000Z");
  assert.equal(m.actual_end, "2026-12-17T17:39:00.000Z"); assert.equal(m.compensation_hours, 5); assert.equal(m.completed, true);
  assert.match(m.start_text, /5:00 AM PST/);
});

test("unscheduled emergency: PDT, reason, doubtful zone flags stay off for a matching label", () => {
  const m = parseMaintenance(post(47370, "[Completed] Unscheduled Emergency Maintenance - October 30, 2026", UNSCHED));
  assert.equal(m.kind, "unscheduled"); assert.equal(m.emergency, true);
  assert.equal(m.start, "2026-10-30T22:00:00.000Z"); assert.equal(m.end, "2026-10-31T00:00:00.000Z");
  assert.match(m.reason, /unexpected issue/); assert.equal(m.actual_end_zone_doubt, false);
  assert.equal(m.actual_end, "2026-10-30T23:25:00.000Z");
});

test("a December post that says PDT is flagged, not corrected", () => {
  const m = parseMaintenance(post(1, "[Completed] Scheduled Maintenance - December 1, 2026", SCHED().replace("9:39 AM PST", "9:39 AM PDT")));
  assert.equal(m.actual_end_zone_doubt, true);
});

test("unreadable time stays null, raw text is absent, nothing guessed", () => {
  const m = parseMaintenance(post(2, "Scheduled Maintenance - Soon", "We will update the servers sometime next week."));
  assert.equal(m.start, null); assert.equal(m.end, null); assert.equal(m.start_text, null);
  const z = parseMaintenance(post(3, "Scheduled Maintenance - X", "starting on Monday, May 4, 2026 at 5:00 AM XYZ. We anticipate the maintenance to last approximately 2 hours"));
  assert.equal(z.start, null, "unknown zone gives no time");
});

test("end after midnight rolls to the next day; cash shop scope; non-maintenance posts are skipped", () => {
  const m = parseMaintenance(post(4, "Scheduled Cash Shop Maintenance - November 19, 2026", "starting on Thursday, November 19, 2026 at 10:00 PM PST (x). We anticipate the maintenance to last approximately 3 hours concluding around 1:00 AM PST (y).\nThis maintenance will not affect your access to log in or play MapleStory Classic World."));
  assert.equal(m.scope, "cash-shop"); assert.equal(m.start, "2026-11-20T06:00:00.000Z"); assert.equal(m.end, "2026-11-20T09:00:00.000Z");
  assert.equal(parseMaintenance({ id: 5, name: "Cash Shop Update: Dec. 9", category: "sale", text: "x" }), null);
});

test("patch notes and version matching", () => {
  const n = parsePatchNotes({ id: 49578, name: "[Updated 12/9] December Update: Hearth and Hollow Patch Notes", category: "update", live_date: "2026-12-08T15:55:00Z", text: "The v.3.0 update is coming soon on December 9." });
  assert.equal(n.version, "3.0"); assert.equal(n.announced_for_text, "December 9");
  assert.equal(parsePatchNotes({ id: 1, name: "Preview", category: "update", text: "" }), null);
  assert.ok(sameUpdate("3.0", "3.0.0")); assert.ok(!sameUpdate("3.0", "3.1.0"));
});

function setup(extractedAt, installedAt) {
  const root = mkdtempSync(join(tmpdir(), "gv-")), DATA = join(root, "data"), patch = join(root, "patchdata");
  mkdirSync(join(DATA, "nexon", "posts"), { recursive: true }); mkdirSync(join(DATA, "game"), { recursive: true }); mkdirSync(patch);
  writeFileSync(join(DATA, "nexon", "posts", "news-50498.json"), JSON.stringify(post(50498, "[COMPLETED] Scheduled Minor Patch - December 17, 2026", SCHED())));
  writeFileSync(join(DATA, "game", "summary.json"), JSON.stringify({ generated: extractedAt, version: 779 }));
  writeFileSync(join(DATA, "game", "source-fingerprint.json"), JSON.stringify({ hash: "abc", files: 3, newest: extractedAt, at: extractedAt }));
  writeFileSync(join(patch, "59813.manifest.hash"), "fc4e96e4b9c33ffa29f31f0ef4214fc7748bf162");
  const at = new Date("2026-12-17T17:39:00Z"); utimesSync(join(patch, "59813.manifest.hash"), at, at);
  return { DATA, patch };
}

test("up_to_date: true after the update ended, false before, null with no posts", () => {
  const now = Date.parse("2026-12-18T20:00:00Z");
  const ok = setup("2026-12-18T15:00:00Z"), s = rebuildGameVersion(ok.DATA, { patchDir: ok.patch, write: false });
  const d = describeGameVersion(s, now);
  assert.equal(d.up_to_date, true); assert.equal(d.extract.version, "3.1.0"); assert.equal(d.extract.build, "59813"); assert.equal(d.latest_news.post_id, 50498);
  assert.equal(d.maintenance.recent.length, 1); assert.equal(d.timeline[0].version, "3.1.0");
  const old = describeGameVersion({ ...s, extract: { ...s.extract, extracted_at: "2026-12-10T00:00:00Z", installed_at: null } }, now);
  assert.equal(old.up_to_date, false); assert.equal(old.extract.version, null);
  const none = describeGameVersion({ extract: s.extract, maintenance: [], patch_notes: [] }, now);
  assert.equal(none.up_to_date, null); assert.ok(none.reason.length > 10);
  const installedLater = describeGameVersion({ ...s, extract: { ...s.extract, extracted_at: "2026-12-17T20:00:00Z", installed_at: "2026-12-18T01:00:00Z" } }, now);
  assert.equal(installedLater.up_to_date, false);
});

test("a maintenance in progress gives null, and a future one is 'next'", () => {
  const ok = setup("2026-12-18T15:00:00Z"), s = rebuildGameVersion(ok.DATA, { patchDir: ok.patch, write: false });
  const m = { ...s.maintenance[0], completed: false, actual_end: null };
  assert.equal(describeGameVersion({ ...s, maintenance: [m] }, Date.parse("2026-12-17T14:00:00Z")).up_to_date, null);
  assert.equal(describeGameVersion({ ...s, maintenance: [m] }, Date.parse("2026-12-17T14:00:00Z")).maintenance.current, true);
  assert.equal(describeGameVersion({ ...s, maintenance: [m] }, Date.parse("2026-12-16T00:00:00Z")).maintenance.next.post_id, 50498);
});
