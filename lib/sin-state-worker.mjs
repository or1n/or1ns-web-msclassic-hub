// Runs the heavy Sin Builder state requests (kill odds per monster, swap deltas, ways to add damage) off the hub's main thread.
// One long-lived worker answers them in turn, so the kill-odds cache survives between requests.
import { parentPort } from "node:worker_threads";
import { runSinState } from "./sin-state.mjs";

parentPort.on("message", ({ id, input }) => {
  try { parentPort.postMessage({ id, ok: true, result: runSinState(input) }); } catch (e) { parentPort.postMessage({ id, ok: false, error: String(e?.message || e).slice(0, 300) }); }
});
