// The OSMS formula page's data: the entries of formulas/osms-formulas.json and a live result computed by CALC (formulas/osms.mjs). What the browser
// sends is only ever a value for an input the worked example already has, checked by type and range; nothing is evaluated as code.
import { readFileSync } from "node:fs";
import { CALC, EQUIVALENCY_WEAPONS } from "../formulas/osms.mjs";
import { WEAPON_MULT } from "../formulas/damage.mjs";

const doc = JSON.parse(readFileSync(new URL("../formulas/osms-formulas.json", import.meta.url), "utf8"));
const byId = new Map(doc.formulas.map((f) => [f.id, f]));
const RESIST = ["immune", "resistant", "neutral", "weak"], MAX = 1e6;
const STATS = ["primary", "secondary", "watk", "attackPower", "masteryLevel", "critRate", "critDamage", "int", "magicAttack"];

// optional inputs the worked example leaves out, at the value that changes nothing
const EXTRA = { "damage.physical": { attackPower: 0 }, "modifier.combo": { comboPct: 0 }, "taken.damage": { attackRatio: 100, resist: 0, bless: 0 } };
const inputsOf = (f) => ({ ...f.example.input, ...EXTRA[f.id] });

/** The allowed words of each text input of one formula, by input path. @param {string} id @returns {Record<string, string[]>} */
function optionsOf(id) {
  const equivalency = id.startsWith("equivalency.");
  const o = {
    job: ["Beginner", "Warrior", "Magician", "Bowman", "Thief"], weapon: Object.keys(WEAPON_MULT), action: ["swing", "stab"], kind: ["regular", "special", "boss"],
    mode: ["physical", "magic"], "stats.weapon": Object.keys(EQUIVALENCY_WEAPONS), from: STATS, to: STATS, "resistances.0": RESIST, "resistances.1": RESIST,
  };
  if (equivalency) delete o.weapon;
  return o;
}

/** The example input with the sent values put in place. Throws a readable Error for a wrong type, an unknown word or a number out of range. */
export function checkedInput(shape, sent, options, path = "") {
  if (Array.isArray(shape) || (shape && typeof shape === "object")) {
    if (sent === undefined) return structuredClone(shape);
    if (!sent || typeof sent !== "object" || Array.isArray(sent) !== Array.isArray(shape)) throw new Error(`${path || "input"}: wrong shape`);
    if (Object.keys(sent).some((k) => !Object.hasOwn(shape, k))) throw new Error(`${path || "input"}: unknown field`);
    const out = Array.isArray(shape) ? [] : {};
    for (const k of Object.keys(shape)) out[k] = checkedInput(shape[k], Object.hasOwn(sent, k) ? sent[k] : undefined, options, path ? `${path}.${k}` : k);
    return out;
  }
  if (sent === undefined) return shape;
  if (typeof sent !== typeof shape) throw new Error(`${path}: expected a ${typeof shape}`);
  if (typeof sent === "number" && !(Number.isFinite(sent) && Math.abs(sent) <= MAX)) throw new Error(`${path}: between -1,000,000 and 1,000,000`);
  if (typeof sent === "string" && !(options[path] ? options[path].includes(sent) : sent === shape)) throw new Error(`${path}: not one of the choices`);
  return sent;
}

/** @returns {{ result: any } | { error: string } | null} null: no such formula */
export function calcFormula(id, sent) {
  const f = byId.get(id);
  if (!f || !Object.hasOwn(CALC, id)) return null;
  let input;
  try { input = checkedInput(inputsOf(f), sent, optionsOf(id)); } catch (e) { return { error: /** @type {Error} */ (e).message }; }
  try { return { result: CALC[id](input) ?? null }; } catch { return { error: "these values cannot be computed" }; }
}

export function osmsPage() {
  return {
    credit: doc.credit, source: doc.source, licence: doc.licence, note: "Not confirmed in game by us.", clientBuild: doc.clientBuild, read: doc.read,
    formulas: doc.formulas.map((f) => ({ id: f.id, section: f.section, name: f.name, expression: f.expression, variables: f.variables, constants: f.constants, conditions: f.conditions, example: f.example, inputs: inputsOf(f), status: f.status, confirmedInGame: f.confirmedInGame, contributors: f.contributors, options: optionsOf(f.id) })),
  };
}
