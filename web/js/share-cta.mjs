// Step 1 of Maple Watch: share the MapleStory window. A big centred card over the preview while nothing is shared, clear states, and a small status chip.
// States: none (never shared) | waiting (the picker is open) | sharing | lost (it was shared, now it is not). `ui.share` keeps { asked, askedAt, was }.
import { html, nothing } from "/shared/js/view.mjs";

export function shareStatus(deps, ui) {
  const s = (ui.share ??= { asked: false, askedAt: 0, was: false });
  if (deps.shareState()) { s.was = true; s.asked = false; return "sharing"; }
  if (s.asked && Date.now() - s.askedAt < 90_000) return "waiting";
  return s.was ? "lost" : "none";
}
const WORDS = { none: "Not shared", waiting: "Waiting for the picker ...", sharing: "Sharing", lost: "Sharing stopped, click to share again" };
/** The big call to action; nothing while sharing. */
export function shareCard(deps, ui, redraw) {
  const st = shareStatus(deps, ui); if (st === "sharing") return nothing;
  const go = () => { ui.share.asked = true; ui.share.askedAt = Date.now(); redraw(); deps.askShare(); };
  return html`<div class="ui-share-cta" role="region" aria-label="Share the game window"><div class="ui-share-cta__card">
    <div class="ui-share-cta__icon" aria-hidden="true">&#9654;</div>
    <h2>${st === "lost" ? "Sharing stopped" : "Step 1: Share your MapleStory window"}</h2>
    <p>${st === "waiting" ? "Waiting for you: pick the MapleStory window in the Chrome window that just opened." : st === "lost" ? "The game window is no longer shared. Click to share it again." : "Maple Watch reads only the picture you share. Nothing is sent to the game."}</p>
    <button class="btn btn--primary btn--lg" type="button" ?disabled=${st === "waiting"} @click=${go}>${st === "lost" ? "Share again" : "Share MapleStory window"}</button>
    <ol class="ui-share-cta__steps"><li>Click the button</li><li>Choose "Window"</li><li>Pick MapleStory</li></ol></div></div>`;
}
/** The chip in the session bar row: state and the live new pictures per second. */
export function shareChip(deps, ui, cap) {
  const st = shareStatus(deps, ui), n = cap?.newFps ?? 0;
  return html`<span class="ui-sharechip" data-state=${st} role="status">${st === "sharing" ? `Sharing: ${n.toFixed(1)} new pictures/s` : WORDS[st]}${st === "sharing" ? nothing : html` <button class="btn btn--sm" type="button" @click=${() => { ui.share.asked = true; ui.share.askedAt = Date.now(); deps.askShare(); }}>Share</button>`}</span>`;
}
