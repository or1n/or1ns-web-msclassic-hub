// Per-app, per-profile settings documents (Sin Builder, Scroll Lab, Market): one JSON document each, versioned, size-capped, with an ETag.
// Stored in the same preference store as theme and nav (lib/prefs-file.mjs, key "doc.<profile>.<app>"): one system, not two.
// The hub has no sign-in yet, so "profile" is a label the page sends (default "default"); the key is already shaped for the day it is real.
// Newest updated_at wins: a write older than the stored document is refused with 409 and the stored document, so the page can reconcile.
import { createHash } from "node:crypto";
import { getPref as fileGet, setPrefAt as fileSet } from "./prefs-file.mjs";

export const DOC_APPS = new Set(["sin-builder", "scroll-lab", "market"]);
export const DOC_MAX = 512 * 1024;      // bytes of one document as JSON
export const DOC_VERSION = 1;           // the shape of the stored envelope; a newer reader migrates an older one
const LEGACY = { "sin-builder": "sinState", "scroll-lab": "labState" };   // the single-key prefs these apps wrote before documents existed
import { cleanProfile as scopeProfile } from "./profile-scope.mjs";

export const docKey = (profile, app) => `doc.${profile}.${app}`;
export const cleanProfile = scopeProfile;   // T13: in cookie mode the request's own random id, else the cleaned name
export const etagOf = (updated_at, size) => `"${createHash("sha1").update(`${updated_at}|${size}`).digest("hex").slice(0, 16)}"`;
const isoOk = (s) => typeof s === "string" && s.length <= 40 && Number.isFinite(Date.parse(s));

/** @param {{ get?: (k: string) => any, set?: (k: string, v: any, at: string) => void, now?: () => number }} [store] */
export function createPrefDocs({ get = fileGet, set = fileSet, now = () => Date.now() } = {}) {
  return {
    /** The stored document or { doc: null }. The old single-key value is served as the first version of the document. */
    read(profile, app) {
      let rec = get(docKey(profile, app));
      let doc = rec?.value?.doc ?? null;
      if (!rec && profile === "default" && LEGACY[app]) {
        const old = get(LEGACY[app]);
        if (old) { try { doc = typeof old.value === "string" ? JSON.parse(old.value) : old.value; rec = old; } catch { doc = null; } }
      }
      const updated_at = doc ? rec.updated_at : null;
      const size = doc ? JSON.stringify(doc).length : 0;
      return { app, profile, v: DOC_VERSION, updated_at, doc, size, etag: doc ? etagOf(updated_at, size) : '"0"' };
    },
    /** @param {string} profile @param {string} app @param {{ doc: any, updated_at?: string | null, v?: number | null }} body @returns {{ status: number, body: any }} */
    write(profile, app, { doc, updated_at, v }) {
      if (doc === null || typeof doc !== "object" || Array.isArray(doc)) return { status: 400, body: { error: "doc must be a JSON object" } };
      if (v != null && (!Number.isInteger(v) || v > DOC_VERSION)) return { status: 400, body: { error: `document version ${v} is newer than this hub understands (${DOC_VERSION})` } };
      const size = JSON.stringify(doc).length;
      if (size > DOC_MAX) return { status: 413, body: { error: `document too large (${size} bytes, at most ${DOC_MAX})` } };
      const cur = this.read(profile, app);
      let at = isoOk(updated_at) ? new Date(updated_at).toISOString() : new Date(now()).toISOString();
      if (Date.parse(at) > now() + 5 * 60e3) at = new Date(now()).toISOString();   // a wrong clock cannot pin the document in the future
      if (cur.doc && Date.parse(cur.updated_at) > Date.parse(at)) return { status: 409, body: { error: "a newer document is stored", stored: { v: cur.v, updated_at: cur.updated_at, doc: cur.doc } } };
      fset(set, docKey(profile, app), { v: DOC_VERSION, doc }, at);
      return { status: 200, body: { ok: true, v: DOC_VERSION, updated_at: at, etag: etagOf(at, size), size } };
    },
  };
}
const fset = (set, key, value, at) => set(key, value, at);
