import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeV4, validateV4, V4_MAX_ELEMENTS } from "./overlay-v4.mjs";
import { migrateV3toV4, toV3, mergePanels, offsetToAt, atToOffset } from "./overlay-v4-migrate.mjs";
import { normalizeV3, migrateV2toV3, toV2 } from "./overlay-v3.mjs";
import { layoutDocument } from "./overlay-layout.mjs";
import { animAt } from "./overlay-anim.mjs";
import { normalizeOverlay, mergeOverlay, overlayForVersion } from "./overlay-config.mjs";
import { NOUN, AREA_LABEL } from "../../../../shared/js/overlay-words.mjs";

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const get = (o, p) => p.split(".").reduce((a, k) => (a === undefined || a === null ? undefined : a[k]), o);
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a} vs ${b}`);

test("migration vectors (v3 fixtures -> expected v4 paths)", () => {
  for (const c of read("./overlay-v4-migration-vectors.json").cases) {
    const v4 = migrateV3toV4(c.v3);
    for (const [p, want] of Object.entries(c.expect)) assert.deepEqual(get(v4, p) ?? null, want, `${c.name}: ${p}`);
  }
});
test("merge vectors (several panels become ONE panel)", () => {
  for (const c of read("./overlay-v4-migration-vectors.json").mergeCases) {
    const v4 = mergePanels(migrateV3toV4(c.v3));
    for (const [p, want] of Object.entries(c.expect)) assert.deepEqual(get(v4, p) ?? null, want, `${c.name}: ${p}`);
  }
});
test("layout vectors (v4 elements -> boxes in px)", () => {
  for (const c of read("./overlay-v4-layout-vectors.json").cases) {
    const got = layoutDocument(normalizeV4({ v: 4, ...c.doc }), c.ctx);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(c.expect).sort(), c.name);
    for (const [id, e] of Object.entries(c.expect)) {
      e.box.forEach((n, i) => near(got[id].box[i], n, 0.02, `${c.name} ${id} box`));
      for (const [k, b] of Object.entries(e.parts)) b.forEach((n, i) => near(got[id].parts[k][i], n, 0.02, `${c.name} ${id} ${k}`));
    }
  }
});
test("animation vectors (bob, pulse, blink, shake, slide, start, finish)", () => {
  for (const c of read("./overlay-anim-vectors.json").cases) for (const s of c.samples) {
    const g = animAt(c.anim, s.t, s.finishAt, c.iconH);
    for (const k of ["dx", "dy", "scale", "alpha"]) near(g[k], s.expect[k], 0.001, `${c.name} t=${s.t} ${k}`);
    assert.equal(g.done, s.expect.done, `${c.name} t=${s.t} done`);
  }
});
test("animation spot checks by hand: bob peak is intensity % of the icon height", () => {
  const bob = (I) => ({ main: { kind: "bob", speed: 1, intensity: I } });
  near(animAt(bob(100), 500, null, 100).dy, -100, 0.001, "peak"); near(animAt(bob(50), 500, null, 100).dy, -50, 0.001, "half"); assert.equal(animAt(bob(0), 500, null, 100).dy, 0);
  assert.equal(animAt({ main: { kind: "blink", speed: 1, intensity: 100 } }, 750, null, 10).alpha, 0);
});
test("offset <-> at round trip", () => {
  assert.deepEqual(offsetToAt(60, -55), { at: "top-right", ox: 10, oy: -5 }); assert.deepEqual(atToOffset("top-right", 10, -5), { cx: 60, cy: -55 });
});
test("normalizeV4: defaults, caps, ids, groups, areas", () => {
  const d = normalizeV4(null);
  assert.equal(d.v, 4); assert.deepEqual(d.groups.map((g) => g.id), ["alerts", "vitals"]); assert.equal(d.watch.areas.map.mode, "auto"); assert.equal(Object.keys(d.watch.areas).length, 6); assert.equal(d.elements.length, 0);
  const many = normalizeV4({ elements: Array.from({ length: 90 }, (_, n) => ({ id: "e" + n })) });
  assert.equal(many.elements.length, V4_MAX_ELEMENTS);
  const odd = normalizeV4({ elements: [{ id: "Bad Id", kind: "zzz", group: "nope", place: { anchor: "x", dx: 500 }, parts: { text: { size: 99, str: "y".repeat(500), color: "red" }, key: { size: "auto" } } }, { id: "a" }, { id: "a" }] });
  const e = odd.elements[0];
  assert.equal(e.id, "element-1"); assert.equal(e.kind, "alert"); assert.equal(e.group, "alerts"); assert.equal(e.place.anchor, "top-right"); assert.equal(e.place.dx, 100);
  assert.equal(e.parts.text.size, 9.17); assert.equal(e.parts.text.str.length, 120); assert.equal(e.parts.text.color, "#ffffff"); assert.equal(e.parts.key.size, "auto");
  assert.notEqual(odd.elements[1].id, odd.elements[2].id);
  const p = normalizeV4({ elements: [{ id: "p", kind: "panel", content: "info", info: { rows: ["perhour", "perhour", "map", "zz"] }, attach: { buffs: "above" } }] }).elements[0];
  assert.deepEqual(p.info.rows, ["perhour", "map"]); assert.equal(p.attach.buffs, "above"); assert.ok(!p.trigger);
  assert.deepEqual(normalizeV4(d), d);
});
test("validateV4 is strict", () => {
  const ok = { v: 4, elements: [{ id: "a", kind: "alert" }, { id: "p", kind: "panel", content: "bars" }] };
  assert.ok(validateV4(ok).ok);
  const bad = (x) => assert.ok(!validateV4(x).ok, JSON.stringify(x).slice(0, 80));
  bad({ ...ok, v: 3 }); bad({ ...ok, extra: 1 }); bad({ v: 4, elements: [{ id: "a", kind: "alert", boom: 1 }] }); bad({ v: 4, elements: [{ id: "A", kind: "alert" }] });
  bad({ v: 4, elements: [{ id: "a", kind: "alert" }, { id: "a", kind: "alert" }] }); bad({ v: 4, elements: [{ id: "a", kind: "aura" }] });
  bad({ v: 4, elements: [{ id: "a", kind: "alert", group: "nope" }] }); bad({ v: 4, elements: [{ id: "a", kind: "alert", place: { anchor: "x" } }] });
  bad({ v: 4, elements: [{ id: "a", kind: "panel", trigger: {} }] }); bad({ v: 4, elements: [{ id: "a", kind: "alert", content: "bars" }] });
  bad({ v: 4, elements: Array.from({ length: 65 }, (_, n) => ({ id: "a" + n, kind: "alert" })) });
  bad({ v: 4, elements: [{ id: "a", kind: "alert", only: [{}, {}, {}] }] });
  bad({ v: 4, elements: [{ id: "a", kind: "alert", parts: { text: { size: 31 } } }] }); bad({ v: 4, elements: [{ id: "a", kind: "alert", parts: { text: { color: "red" } } }] });
  bad({ v: 4, elements: [{ id: "a", kind: "alert", parts: { icon: { zz: 1 } } }] }); bad({ v: 4, elements: [{ id: "a", kind: "alert", fx: { anim: { main: { kind: "spin" } } } }] });
  bad({ v: 4, elements: [{ id: "p", kind: "panel", info: { rows: ["nope"] } }] }); bad({ v: 4, watch: { areas: { nope: {} } } }); bad({ v: 4, groups: [{ id: "g", mode: "both" }] });
});
test("bar.style, key size and part sizes are carried through", () => {
  const e = normalizeV4({ elements: [{ id: "p", kind: "panel", content: "exp-bar", parts: { bar: { stat: "exp", style: "maple", w: 25, h: 3 }, key: { size: 60 } } }] }).elements[0];
  assert.equal(e.parts.bar.style, "maple"); assert.equal(e.parts.bar.w, 25); assert.equal(e.parts.key.size, 60); assert.equal(e.parts.key.match, false);
});
test("panel look: validated by normalizeLook, absent or invalid = game look, preset fills, bar part accepts a look, font game", () => {
  const p = (look) => normalizeV4({ elements: [{ id: "p", kind: "panel", content: "bars", look }] }).elements[0].look;
  assert.equal(p(undefined).preset, "game"); assert.equal(p(undefined).frame, true); assert.equal(p("junk").preset, "game"); assert.equal(p({ preset: "nope", gradient: "x" }).gradient, "panel");
  const m = p({ preset: "minimal" }); assert.equal(m.preset, "minimal"); assert.equal(m.frame, false);
  assert.equal(p({ preset: "custom", labelPos: "inside", gap: 99 }).labelPos, "inside-left"); assert.ok(p({ gap: 99 }).gap <= 8);
  assert.equal(normalizeV4({ elements: [{ id: "a", kind: "alert", look: { preset: "compact" } }] }).elements[0].look, undefined);
  const b = normalizeV4({ elements: [{ id: "p", kind: "panel", parts: { bar: { stat: "hp", look: { preset: "compact" } } } }] }).elements[0].parts.bar;
  assert.equal(b.look.preset, "compact"); assert.equal(b.style, "game");
  assert.equal(normalizeV4({ elements: [{ id: "a", kind: "alert", parts: { text: { font: "game" } } }] }).elements[0].parts.text.font, "game");
  assert.ok(validateV4({ v: 4, elements: [{ id: "p", kind: "panel", look: { preset: "top-strip", frame: false, labelPos: "inside" } }] }).ok);
  const bad = (look) => assert.ok(!validateV4({ v: 4, elements: [{ id: "p", kind: "panel", look }] }).ok, JSON.stringify(look));
  bad({ preset: "fancy" }); bad({ gradient: "left" }); bad({ boom: 1 }); bad({ frame: "yes" }); bad({ gap: 9 }); bad({ labelSize: 4 }); bad("x");
  assert.ok(!validateV4({ v: 4, elements: [{ id: "p", kind: "panel", parts: { bar: { look: { preset: "x" } } } }] }).ok);
  const d = normalizeV4({ elements: [{ id: "p", kind: "panel", look: { preset: "compact" } }] }); assert.deepEqual(normalizeV4(d), d);
});
test("ONE panel: show / details / buffsAttach / order, defaults, old fields kept as mirrors, strict validation", () => {
  const p = (x) => normalizeV4({ elements: [{ id: "p", kind: "panel", ...x }] }).elements[0];
  const d = p({}); assert.deepEqual(d.show, { hp: true, mp: true, exp: true, details: false, map: false, buffs: false }); assert.equal(d.order, "bars-first"); assert.equal(d.buffsAttach, "above"); assert.equal(d.content, "bars");
  const o = p({ content: "info", info: { rows: ["map", "ttl"] }, attach: { buffs: "below" } }); assert.equal(o.show.hp, false); assert.equal(o.show.map, true); assert.deepEqual(o.details, ["ttl"]); assert.equal(o.buffsAttach, "below"); assert.equal(o.show.buffs, true);
  const n = p({ show: { hp: false, mp: false, exp: true, details: true, map: true, buffs: true }, details: ["perhour", "perhour", "nope", "gained"], buffsAttach: "alone", order: "details-first" });
  assert.deepEqual(n.details, ["perhour", "gained"]); assert.equal(n.content, "exp-bar"); assert.deepEqual(n.info.rows, ["perhour", "gained", "map"]); assert.equal(n.attach.buffs, "alone-top"); assert.equal(n.order, "details-first");
  assert.deepEqual(normalizeV4({ elements: [n] }).elements[0], n);
  assert.equal(p({ content: "buffs" }).buffsAttach, "alone"); assert.equal(p({ content: "buffs" }).attach.buffs, "off");
  const ok = (x) => validateV4({ v: 4, elements: [{ id: "p", kind: "panel", ...x }] }).ok;
  assert.ok(ok({ show: { hp: true, details: true }, details: ["ttl"], buffsAttach: "below", order: "details-first" }));
  assert.ok(!ok({ show: { boom: true } })); assert.ok(!ok({ show: { hp: "yes" } })); assert.ok(!ok({ show: [] })); assert.ok(!ok({ details: ["map"] })); assert.ok(!ok({ details: "x" }));
  assert.ok(!ok({ buffsAttach: "alone-top" })); assert.ok(!ok({ order: "random" }));
  assert.ok(!validateV4({ v: 4, elements: [{ id: "a", kind: "alert", show: { hp: true } }] }).ok);
});
test("mergePanels is idempotent and normalizeOverlay merges old stored panels", () => {
  const old = { v: 4, elements: [{ id: "b", kind: "panel", content: "bars" }, { id: "i", kind: "panel", content: "info", info: { rows: ["perhour", "map"] } }, { id: "u", kind: "panel", content: "buffs" }, { id: "a", kind: "alert" }] };
  const d = normalizeOverlay(old), pan = d.elements.filter((e) => e.kind === "panel");
  assert.equal(pan.length, 1); assert.equal(pan[0].id, "b"); assert.ok(pan[0].show.hp && pan[0].show.details && pan[0].show.map && pan[0].show.buffs); assert.deepEqual(pan[0].details, ["perhour"]);
  assert.equal(d.elements.length, 2); assert.deepEqual(mergePanels(d), d); assert.deepEqual(normalizeOverlay(d), d);
});
test("toV3 gives old clients a readable v3 (and v2 behind it)", () => {
  const v3 = normalizeV3(migrateV2toV3({ design: { text: "{buff}", x: 90, y: 10, size: 4, arr: {} }, parseFps: 20 }));
  const back = toV3(migrateV3toV4(v3)), a = back.auras[0];
  assert.equal(back.v, 3); assert.equal(a.id, "buff-alert"); assert.equal(a.kind, "buff"); assert.equal(a.layout.anchor, "top-right"); assert.equal(a.layout.dx, -10);
  assert.deepEqual(a.display.map((p) => p.type), ["icon", "key", "text"]); assert.equal(a.display[2].down, v3.auras[0].display[2].down);
  assert.equal(toV2(back).v, 2);
  const rd = toV3(normalizeV4({ elements: [{ id: "r", kind: "panel", content: "bars", info: { rows: ["perhour"] } }, { id: "m", kind: "panel", content: "info", info: { rows: ["map"] } }, { id: "b", kind: "panel", content: "buffs" }] }));
  assert.deepEqual(rd.auras.map((x) => x.kind), ["readout", "map", "buff-row"]);
  const one = toV3(normalizeV4({ elements: [{ id: "p", kind: "panel", show: { hp: true, mp: false, exp: true, details: true, map: true, buffs: true }, details: ["perhour"] }] }));
  assert.deepEqual(one.auras.map((x) => x.kind), ["readout", "buff-row"]); assert.ok(one.auras[0].display.some((q) => q.type === "text" && q.text.includes("{map}"))); assert.equal(rd.auras[0].display.filter((p) => p.type === "bar").length, 3);
});
test("normalizeOverlay: v4, v3 and v2 files all give v4; newer is refused", () => {
  assert.equal(normalizeOverlay(null).v, 4); assert.equal(normalizeOverlay({ v: 3, rev: 5, auras: [{ id: "h", kind: "hp" }] }).rev, 5);
  assert.equal(normalizeOverlay({ design: { text: "a" } }).elements[0].id, "buff-alert");
  assert.throws(() => normalizeOverlay({ v: 5 }), (e) => e.code === "newer");
  const d = normalizeOverlay({ v: 4, elements: [{ id: "x", kind: "alert" }] });
  assert.equal(overlayForVersion(d, 3).v, 3); assert.equal(overlayForVersion(d, 2).v, 2); assert.equal(overlayForVersion(d, 4).v, 4);
});
test("mergeOverlay v4: rev 409, strict 400, v3 body migrates, v2 body keeps elements", () => {
  const s = normalizeOverlay(null), doc = { ...s, elements: [{ id: "hp-low", kind: "alert", trigger: { source: "hp", when: "below", pct: 25 } }] };
  const a = mergeOverlay(s, doc); assert.ok(a.ok); assert.equal(a.doc.rev, 1); assert.equal(a.doc.elements[0].trigger.pct, 25);
  const st = mergeOverlay(a.doc, doc); assert.equal(st.status, 409); assert.equal(st.current.v, 4);
  assert.equal(mergeOverlay(s, { ...doc, extra: 1 }).status, 400); assert.equal(mergeOverlay(s, { ...doc, rev: undefined }).status, 409); assert.equal(mergeOverlay(s, { v: 9 }).status, 422);
  const v3 = mergeOverlay(a.doc, { ...toV3(a.doc), rev: 1 }); assert.ok(v3.ok); assert.equal(v3.doc.v, 4); assert.equal(v3.doc.elements[0].kind, "alert");
  const v2 = mergeOverlay(a.doc, { design: { text: "z" } }); assert.ok(v2.ok); assert.ok(v2.doc.elements.some((e) => e.id === "buff-alert")); assert.ok(v2.doc.elements.some((e) => e.id === "hp-low"));
  assert.equal(mergeOverlay(a.doc, { elements: {} }).status, 400);
});
test("words: the JS constants equal overlay-words.json (C# reads the JSON)", () => {
  const j = read("./overlay-words.json"); assert.deepEqual(j.NOUN, NOUN); assert.deepEqual(j.AREA_LABEL, AREA_LABEL);
  assert.equal(NOUN.alert, "Alert"); assert.equal(NOUN.panel, "Panel"); assert.equal(AREA_LABEL.map, "Map watch area");
});
