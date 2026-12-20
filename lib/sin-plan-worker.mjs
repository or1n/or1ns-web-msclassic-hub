// Runs one Sin Builder planner search off the hub's main thread (it can take seconds; the hub must keep answering the extension).
import { parentPort, workerData } from "node:worker_threads";
import { runSinPlan } from "./sin-plan.mjs";
try { parentPort.postMessage({ ok: true, result: runSinPlan(workerData) }); } catch (e) { parentPort.postMessage({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
