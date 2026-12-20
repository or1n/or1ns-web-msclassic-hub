// C8: the heavy read-only builds, run by a worker thread (shared/node/db-worker.mjs) with its own read-only connection.
// Same functions the hub used to call inline, so the answers are identical.
import { buildInflation } from "./market-inflation.mjs";
import { fitCalibration } from "./market-calibration.mjs";
import { ownIcons } from "./own-icons.mjs";

/** @param {any} db @param {string} DATA */
export const inflationJob = (db, DATA) => ownIcons(buildInflation(db, DATA));
/** @param {any} db */
export const calibrationJob = (db) => fitCalibration(db);
