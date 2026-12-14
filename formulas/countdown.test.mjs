import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prepare, readSeconds, readMinutes, readCountdown, N } from "./countdown.mjs";

const file = fileURLToPath(new URL("../data/game/countdown-digits.json", import.meta.url));
const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
const blank = () => Array.from({ length: N * N }, () => ({ y: 0, d: 0, w: 0 }));
const ring = (px) => { const s = new Set(px), out = new Set(); for (const k of s) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = (k % N) + dx, y = ((k / N) | 0) + dy; if (x >= 0 && y >= 0 && x < N && y < N && !s.has(y * N + x)) out.add(y * N + x); } return out; };
const drawSeconds = (v) => { const c = blank(); data.seconds[v].forEach((k) => { c[k].y = 1; }); ring(data.seconds[v]).forEach((k) => { c[k].d = 1; }); return c; };
const drawMinutes = (v) => { const c = blank(); data.minutes[v].forEach((k) => { c[k].w = 1; }); return c; };

test("every second 5..59 is read back as itself", { skip: !data }, () => {
  const p = prepare(data); let wrong = [];
  for (let v = 5; v <= 59; v++) { const r = readSeconds(drawSeconds(v), p); if (r?.value !== v) wrong.push(v); }
  assert.deepEqual(wrong, []);
});

test("every minute template is read back as itself", { skip: !data }, () => {
  const p = prepare(data); const wrong = [];
  for (const v of Object.keys(data.minutes)) { const r = readMinutes(drawMinutes(v), p); if (r?.value !== Number(v)) wrong.push(v); }
  assert.deepEqual(wrong, []);
});

test("an icon without digits reads as none", { skip: !data }, () => {
  assert.equal(readCountdown(blank(), prepare(data)).kind, "none");
});

test("seconds win over minutes and noise does not make a number", { skip: !data }, () => {
  const p = prepare(data), c = drawSeconds(30); assert.deepEqual([readCountdown(c, p).kind, readCountdown(c, p).seconds], ["seconds", 30]);
  const noise = blank(); for (let k = 0; k < N * N; k += 37) noise[k].y = 1; assert.equal(readSeconds(noise, p), null);
});
