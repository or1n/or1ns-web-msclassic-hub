// A token per Chrome-extension device. Every write the extension makes carries it (X-Hub-Token); the hub keeps only a hash.
// A device enrols once per browser start (the worker keeps the token in chrome.storage.session, memory only) and gets a new token each time.
// Revoking a device refuses its token at once AND refuses it a new one until you allow it again, so a leaked token ends with the revoke.
// (A hostile copy of the extension itself could still enrol as a new device: the pinned extension id is the first gate, this is the second.)
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { writeFileSync, renameSync } from "node:fs";
import { readOwnerFile, badFile } from "./owner-file.mjs";

const hash = (t) => createHash("sha256").update(String(t)).digest();

/** @param {string} file @param {{ now?: () => number }} [o] */
export function createTokenStore(file, { now = () => Date.now() } = {}) {
  /** @type {{ devices: Array<{ id: string, device: string, name: string, hash: string, created: string, lastUsed: string | null, revoked: boolean }> }} */
  let st = { devices: [] };
  const stored = readOwnerFile(file, st);
  const bad = stored.bad || !Array.isArray(stored.data?.devices);   // then revocations are unknown: no new tokens, no overwrite
  if (!bad) st = stored.data;
  let saveT = null;
  const save = () => { if (bad) return; try { writeFileSync(file + ".tmp", JSON.stringify(st)); renameSync(file + ".tmp", file); } catch { /* next time */ } };
  const iso = () => new Date(now()).toISOString();
  return {
    /** @returns {{ id: string, token: string } | { error: string, revoked?: boolean }} */
    enrol(device, name) {
      const dev = String(device ?? "");
      if (bad) return { error: badFile(file).message };
      if (!/^[\w-]{8,64}$/.test(dev)) return { error: "bad device id" };
      const token = randomBytes(32).toString("hex"), have = st.devices.find((d) => d.device === dev);
      if (have?.revoked) return { error: "this device was revoked: allow it again from the hub (POST /api/ext/allow)", revoked: true };
      const label = String(name ?? "Chrome extension").slice(0, 80);
      if (have) { have.hash = hash(token).toString("hex"); have.name = label; save(); return { id: have.id, token }; }
      const d = { id: randomBytes(4).toString("hex"), device: dev, name: label, hash: hash(token).toString("hex"), created: iso(), lastUsed: null, revoked: false };
      st.devices.push(d); save(); return { id: d.id, token };
    },
    /** The device a token belongs to, or null (unknown, wrong or revoked). */
    verify(token) {
      if (typeof token !== "string" || token.length < 32 || token.length > 200) return null;
      const h = hash(token);
      for (const d of st.devices) {
        if (d.revoked) continue;
        const dh = Buffer.from(d.hash, "hex"); if (dh.length === h.length && timingSafeEqual(dh, h)) { d.lastUsed = iso(); clearTimeout(saveT); saveT = setTimeout(save, 30000); return d; }
      }
      return null;
    },
    revoke(id) { const d = st.devices.find((x) => x.id === id); if (!d) return false; d.revoked = true; save(); return true; },
    allow(device) { const d = st.devices.find((x) => x.device === device || x.id === device); if (!d) return false; d.revoked = false; save(); return true; },
    /** Without hashes or device secrets. */
    list() { return st.devices.map((d) => ({ id: d.id, name: d.name, created: d.created, last_used: d.lastUsed, revoked: d.revoked })); },
  };
}

/** Writes from a Chrome extension need a valid token (everything else is judged by the other guards). `MSC_EXT_TOKEN=off` turns the check off. */
export function extTokenRefusal(req, path, store, { enabled = process.env.MSC_EXT_TOKEN !== "off" } = {}) {
  if (!enabled || ["GET", "HEAD", "OPTIONS"].includes(String(req.method))) return "";
  const origin = String(req.headers?.origin ?? "");
  if (!origin.startsWith("chrome-extension://") || path === "/api/ext/token") return "";
  return store.verify(String(req.headers?.["x-hub-token"] ?? "")) ? "" : "the extension's token is missing, wrong or revoked (it enrols again by itself unless the device was revoked)";
}
