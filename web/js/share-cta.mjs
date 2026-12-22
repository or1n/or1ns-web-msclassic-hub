// Step 1 of Maple Watch: share the MapleStory window. A compact bar along the bottom edge of the preview while nothing is shared (the centre, where alerts sit, stays free), clear states, and a small status chip.
// States: none (never shared) | waiting (the picker is open) | sharing | lost (it was shared, now it is not). `ui.share` keeps { asked, askedAt, was }.
import { html, nothing } from "/shared/js/view.mjs";

export function shareStatus(deps, ui) {
  const s = (ui.share ??= { asked: false, askedAt: 0, was: false });
  if (deps.shareState()) { s.was = true; s.asked = false; return "sharing"; }
  if (s.asked && Date.now() - s.askedAt < 90_000) return "waiting";
  return s.was ? "lost" : "none";
}
const WORDS = { none: "Not shared", waiting: "Waiting for the picker ...", sharing: "Sharing", lost: "Sharing stopped, click to share again" };
/** The call to action: one row (title, button, short hint) on the preview's bottom edge; nothing while sharing. */
export function shareCard(deps, ui, redraw) {
  const st = shareStatus(deps, ui); if (st === "sharing") return nothing;
  const go = () => { ui.share.asked = true; ui.share.askedAt = Date.now(); redraw(); deps.askShare(); };
  return html`<div class="ui-share-cta" role="region" aria-label="Share the game window">
    <h2>${st === "lost" ? "Sharing stopped" : "Step 1: Share the game"}</h2>
    <button class="btn btn--primary btn--lg" type="button" ?disabled=${st === "waiting"} @click=${go}>${st === "lost" ? "Share again" : "Share MapleStory window"}</button>
    <p>${st === "waiting" ? "Pick it in the dialog." : 'Choose "Window".'}</p></div>`;
}
/** The chip in the session bar row: state and the live new pictures per second. */
export function shareChip(deps, ui, cap) {
  const st = shareStatus(deps, ui), n = cap?.newFps ?? 0;
  return html`<span class="ui-sharechip" data-state=${st} role="status">${st === "sharing" ? `Sharing: ${n.toFixed(1)} new pictures/s` : WORDS[st]}${st === "sharing" ? nothing : html` <button class="btn btn--sm" type="button" @click=${() => { ui.share.asked = true; ui.share.askedAt = Date.now(); deps.askShare(); }}>Share</button>`}</span>`;
}
