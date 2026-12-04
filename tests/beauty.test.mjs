import assert from "node:assert/strict";
import { parseBeauty } from "../lib/beauty.mjs";
const t = `Hair & face\nBeauty · Period 4\nOn sale\nHair\nFace\nHair color\nBlack\nMale\nSweet Flip Hair\n16.67%\nCute Boy Hair\n16.67%\nFemale\nAria Hair\n16.67%\nSignature Hair / Face lists\nHair\nFace\nHair color\nBlack\nMale\nBowl Cut\nMane\nFemale\nBridget\nWhich coupon do I need?\nUse hair`;
const r = parseBeauty(t);
assert.equal(r.length, 6);
assert.deepEqual(r[0], { kind: "hair", gender: "male", name: "Sweet Flip Hair", source: "mystery", period: 4, rate: 0.1667 });
assert.deepEqual(r.filter((x) => x.source === "signature").map((x) => x.gender + ":" + x.name), ["male:Bowl Cut", "male:Mane", "female:Bridget"]);
console.log("beauty: passed");
