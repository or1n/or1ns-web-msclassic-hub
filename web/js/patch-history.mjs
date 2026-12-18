// Patch history block: one fetch + one lit-html template, shared by the item card and the game detail pages.
import { html, render, nothing } from "/shared/js/view.mjs";

const BADGE = { buff: "ok", nerf: "bad", new: "", removed: "bad", fix: "" };

/** Fetch an entity's patch changes; null when the route is missing or empty. */
/** @param {{ kind: string, id?: any, q?: string, limit?: number }} o */
export async function patchHistory({ kind, id, q, limit = 50 }) {
  const p = new URLSearchParams({ kind, limit: String(limit) });
  if (id != null && id !== "") p.set("entity_id", String(id));
  if (q) p.set("q", q);
  try {
    const r = await fetch("/api/nexon/changes?" + p, { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return d && Array.isArray(d.rows) && d.rows.length ? d : null;
  } catch { return null; }
}

/** The block itself. */
export function patchHistoryView(d) {
  if (!d) return nothing;
  const kind = (r) => String(r.direction && BADGE[r.direction] !== undefined ? r.direction : r.type || "");
  return html`<h3 class="small">Patch history</h3>
    <p class="small muted">${d.total ?? d.rows.length} change${(d.total ?? d.rows.length) === 1 ? "" : "s"} in Nexon patch notes.</p>
    <table class="small"><thead><tr><th>Date</th><th>Type</th><th>Change</th><th>Post</th></tr></thead><tbody>${d.rows.map((r) => html`<tr>
      <td>${String(r.date || "").slice(0, 10)}</td>
      <td><span class="badge ph-${kind(r) || "change"}">${kind(r) === "buff" ? "▲ " : kind(r) === "nerf" ? "▼ " : ""}${kind(r) || "change"}</span></td>
      <td>${r.property ? html`<b>${r.property}</b>${r.from != null || r.to != null ? html`: ${r.from ?? "—"} → ${r.to ?? "—"}` : nothing} ` : nothing}${r.text || ""}</td>
      <td>${r.url ? html`<a href=${r.url} target="_blank" rel="noopener">${r.post || "post"}</a>` : r.post || ""}</td></tr>`)}</tbody></table>`;
}

/** Fill a host element, quietly doing nothing when there is no history. */
export async function mountPatchHistory(host, opts) {
  if (!host) return;
  const d = await patchHistory(opts);
  if (d && host.isConnected) render(patchHistoryView(d), host);
}
