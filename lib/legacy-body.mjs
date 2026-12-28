// Routes moved from `if` checks onto route tables keep their old answers: a body that is missing, not JSON, not an object or too big
// used to get the route's own 400 message. It is handed to the table as {} so the route's body validator gives that same message.
import { parseJsonSafe } from "../../../../shared/node/schema.mjs";

const asObject = (/** @type {string} */ raw) => {
  try { const v = parseJsonSafe(raw); return v && typeof v === "object" ? JSON.stringify(v) : "{}"; } catch { return "{}"; }
};

/**
 * Call before dispatching the tables. `routes` lists [path or pattern, byte limit] of the moved POST routes; limit 0 means the route takes no body
 * and whatever is sent is not read.
 * @param {any} req @param {string} path @param {Function | undefined} readBody @param {Array<[string | RegExp, number]>} routes
 */
export function keepLegacyBody(req, path, readBody, routes) {
  if (req.method !== "POST") return;
  const hit = routes.find(([m]) => (typeof m === "string" ? m === path : m.test(path)));
  if (!hit) return;
  const limit = hit[1];
  req.bodyPromise = limit ? Promise.resolve(req.bodyPromise ?? readBody?.(req, limit)).then(asObject, () => "{}") : Promise.resolve("{}");
}

/** A body validator with the route's own message. @param {(v: any) => unknown} test @param {string} error */
export const needs = (test, error) => (/** @type {any} */ v) => (test(v) ? { ok: true, value: v } : { ok: false, error });

/** The validator of a route that takes no body. */
export const noBody = (/** @type {any} */ v) => ({ ok: true, value: v });
