// M5: a still of the MapleStory window, drawn once a second from the capture the page already holds (the single screen share every reader uses).
// Nothing is sent to the hub. Usage:
//   const fp = mountFramePreview(hostEl, { grab: () => ({ source: SRC(), w: SW(), h: SH() }), overlay: ({ w, h }) => html`<div class="area">...</div>` });
//   or with the Vitals capture: grab: () => cap.full()   (a canvas is accepted as is).
// grab returns { source, w, h } (video, VideoFrame or canvas; w,h the source size in pixels) or null when nothing is shared yet.
// The overlay layer sits exactly on the picture, so area rectangles can use percentages of w and h. Call fp.refresh() after areas change; fp.stop() on leave.
// It draws only while the host is on screen and the tab visible.
import { html, render, nothing } from "/shared/js/view.mjs";
import { createThrottle } from "./frame-throttle.mjs";

/** @param {any} g @returns {{ source: any, w: number, h: number } | null} */
function norm(g) {
  if (!g) return null;
  if (g.source) return g.w > 0 && g.h > 0 ? g : null;
  return g.width > 0 && g.height > 0 ? { source: g, w: g.width, h: g.height } : null;
}

/**
 * @param {HTMLElement} host
 * @param {{ grab: () => any, overlay?: (size: { w: number, h: number }) => any, intervalMs?: number }} opts
 */
export function mountFramePreview(host, { grab, overlay, intervalMs = 1000 }) {
  const gate = createThrottle(intervalMs), canvas = document.createElement("canvas"), cx = canvas.getContext("2d");
  canvas.className = "ui-still__img"; canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "Latest picture of the MapleStory window");
  let has = false, size = { w: 0, h: 0 }, drawnAt = 0, inView = true, stopped = false;

  const view = () => render(html`
    <div class="ui-still" role="group" aria-label="Game window preview, one picture per second">
      <div class="ui-still__stage">
        ${has ? canvas : nothing}
        ${has && overlay ? html`<div class="ui-still__overlay">${overlay(size)}</div>` : nothing}
        ${has ? nothing : html`<p class="ui-still__empty" role="status">No picture yet: share the MapleStory window first.</p>`}
      </div>
      ${has ? html`<p class="ui-still__caption">Still picture, updates every second (${Math.max(0, Math.round((performance.now() - drawnAt) / 1000))} s old).</p>` : nothing}
    </div>`, host);

  function tick() {
    if (stopped || !inView || document.hidden) return;
    const now = performance.now(); if (!gate.due(now)) return;
    gate.mark(now);
    const g = norm((() => { try { return grab(); } catch { return null; } })());
    const was = has;
    if (!g) has = false;
    else {
      if (canvas.width !== g.w || canvas.height !== g.h) { canvas.width = g.w; canvas.height = g.h; }
      try { cx?.drawImage(g.source, 0, 0, g.w, g.h); has = true; size = { w: g.w, h: g.h }; drawnAt = now; } catch { has = false; }
    }
    if (has || was) view();
  }

  const io = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => { inView = es.some((e) => e.isIntersecting); if (inView) tick(); }) : null;
  io?.observe(host);
  const onVis = () => { if (!document.hidden) tick(); };
  document.addEventListener("visibilitychange", onVis);
  const timer = window.setInterval(tick, 250);
  view(); tick();

  return {
    refresh: view,
    size: () => size,
    /** Draws a new still now, even inside the second (after the user shares or changes the window). */
    snapshot() { gate.reset(); tick(); },
    stop() { stopped = true; clearInterval(timer); io?.disconnect(); document.removeEventListener("visibilitychange", onVis); },
  };
}
