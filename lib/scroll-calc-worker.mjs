// Runs one Scroll Lab calculation off the hub's main thread (Hot searches take seconds; the hub must keep answering the extension).
import { parentPort, workerData } from "node:worker_threads";
import { runScroll } from "./scroll-calc.mjs";
try { parentPort.postMessage({ ok: true, result: runScroll(workerData.op, workerData.input) }); } catch (e) { parentPort.postMessage({ ok: false, error: String(e?.message || e).slice(0, 300) }); }
