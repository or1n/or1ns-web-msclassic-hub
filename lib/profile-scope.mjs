// T13 (C2): who is "the profile" of a request. Two modes, chosen by MSC_PROFILE_MODE (default "named", nothing changes):
//   named  the page names its profile (?profile= or the body), as today: a label, not a secret.
//   cookie the server hands every browser a random profile id in a cookie (msc_pid, 32 hex, HttpOnly, SameSite=Lax) and uses ONLY that id.
//          A ?profile= or body "profile" the page sends is ignored, so profile A can never name profile B (no IDOR: the id is the key, and it is never guessable).
// The id is carried through the request with AsyncLocalStorage, so every existing route keeps asking cleanProfile() and gets the scoped id,
// and every query keeps its `WHERE profile = ?` filter in SQL.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

export const PROFILE_RE = /^[a-z0-9_-]{1,40}$/;
export const COOKIE = "msc_pid";
const ID_RE = /^[a-f0-9]{32}$/;
const als = new AsyncLocalStorage();

/** "named" (default) or "cookie". Any other word fails closed to "cookie" (never the looser mode by a typo). */
export const profileMode = (env = process.env) => { const m = String(env.MSC_PROFILE_MODE || "named").trim().toLowerCase(); return m === "named" || m === "" ? "named" : "cookie"; };

export const newProfileId = () => randomBytes(16).toString("hex");

/** The profile id in a request's cookie, or "" when there is none or it is not a well-formed id. */
export function profileIdOf(req) {
  for (const part of String(req.headers?.cookie || "").split(";")) { const i = part.indexOf("="); if (i > 0 && part.slice(0, i).trim() === COOKIE) { const v = part.slice(i + 1).trim(); return ID_RE.test(v) ? v : ""; } }
  return "";
}

/** The profile a page asked for by name, cleaned, or null. In cookie mode (inside run()) the scoped id wins and the asked name is ignored. */
export function cleanProfile(raw) {
  const forced = als.getStore();
  if (forced) return forced;
  const s = String(raw || "default").toLowerCase();
  return PROFILE_RE.test(s) ? s : null;
}

/** The scoped profile of this request, or null when named mode is in use. */
export const scopedProfile = () => als.getStore() || null;

/**
 * Wraps a request handler: in cookie mode it finds or mints the profile id (Set-Cookie on a new one) and runs the handler inside that scope.
 * @param {(req: any, res: any, ...rest: any[]) => any} handler @param {{ mode?: string, secure?: boolean }} [o]
 */
export function withProfileScope(handler, { mode = profileMode(), secure = false } = {}) {
  if (mode !== "cookie") return handler;
  return (req, res, ...rest) => {
    let id = profileIdOf(req);
    if (!id) { id = newProfileId(); if (!res.headersSent) res.setHeader("Set-Cookie", `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`); }
    return als.run(id, () => handler(req, res, ...rest));
  };
}

/** For tests and scripts: run a function as one profile. */
export const runAsProfile = (id, fn) => als.run(id, fn);
