import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { decode } from "./png.mjs";

const dir = new URL("../data/sprites/ui-atlas/", import.meta.url);
const ui = new URL("../data/sprites/ui/", import.meta.url);
test("atlas pixels equal their source pixels (no resampling)", { skip: !existsSync(new URL("atlas.json", dir)) }, () => {
  const a = JSON.parse(readFileSync(new URL("atlas.json", dir), "utf8")), img = decode(new URL("atlas.png", dir));
  for (const [name, rel] of [["check-0", "Basic/CheckBox/0/0.png"], ["digit-7", "Basic/ItemNo/7.png"], ["scr-thumb1", "Basic/VScr3/enabled/thumb1.png"]]) {
    const r = a.sprites[name], src = decode(new URL(rel, ui));
    assert.equal(r.w, src.w); assert.equal(r.h, src.h);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) for (let c = 0; c < 4; c++) assert.equal(img.rgba[((r.y + y) * img.w + r.x + x) * 4 + c], src.rgba[(y * src.w + x) * 4 + c], `${name} ${x},${y}`);
  }
});
