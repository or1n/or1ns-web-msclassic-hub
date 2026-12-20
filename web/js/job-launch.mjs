// Queue a job for the extension from a hub page: the hub stores it, the page opens the site where the extension runs it.
import { hubPost } from "/shared/js/hub.mjs";

/** @param {string} kind @param {Record<string, any>} [params] @param {{ open?: boolean }} [o] */
export async function queueJob(kind, params = {}, { open = true } = {}) {
  const r = await hubPost("/api/jobs", { kind, params, return_url: location.href, created_by: "hub page" });
  if (open && r.open_url) window.open(r.open_url, "_blank", "noopener");
  return r;
}

/** "3 min 20 s", "45 s", "1 h 5 min"; "" when unknown. @param {number|null|undefined} s */
export function fmtEta(s) {
  if (s == null || !Number.isFinite(s)) return "";
  if (s < 60) return `${Math.max(0, Math.round(s))} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}
