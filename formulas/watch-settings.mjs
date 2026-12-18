// Maple Watch settings: ONE record per profile for every reader (buffs keep their own long list in the buff store; this holds what the
// other readers and the rules need). Pure: no DOM, no storage. The page keeps the record under `msclassic.maplewatch.v1.<profile>`;
// the "msclassic." prefix is synced to the hub by shared/js/central-store.mjs, so it follows the player across browsers.

export const VERSION = 1;
export const RATE_WINDOWS = [60_000, 300_000, 900_000, 3_600_000];
export const AREAS = ["hp", "mp", "exp"];

/** Storage key for a profile ("default" when none is given). */
export const keyFor = (profile) => `msclassic.maplewatch.v${VERSION}.${String(profile || "default").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 40) || "default"}`;

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.max(lo, Math.min(hi, Number(v))) : d);

/** One rule: alert below a percent or a value; the key press is a separate opt-in with its own cool-down. */
export function normalizeRule(r) {
  const area = AREAS.includes(r?.area) ? r.area : "hp";
  const key = r?.press && typeof r.press === "object" ? r.press : {};
  return {
    id: String(r?.id || `${area}-${Math.random().toString(36).slice(2, 8)}`).slice(0, 40),
    area, on: r?.on !== false,
    mode: r?.mode === "value" ? "value" : "pct",
    below: clamp(r?.below, 0, area === "exp" ? 100 : 1e9, area === "exp" ? 5 : 30),
    alert: r?.alert !== false,
    press: { enabled: key.enabled === true, key: String(key.key ?? "").slice(0, 12), cooldownMs: clamp(key.cooldownMs, 1000, 600_000, 15_000) },
  };
}

/** Whatever was stored (or nothing) becomes a complete, bounded record. Keys are OFF unless the owner turned them on. */
export function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    v: VERSION,
    vitals: { windowMs: RATE_WINDOWS.includes(r.vitals?.windowMs) ? r.vitals.windowMs : 300_000, sprites: r.vitals?.sprites !== false },
    rules: { keysEnabled: r.rules?.keysEnabled === true, list: (Array.isArray(r.rules?.list) ? r.rules.list : []).slice(0, 12).map(normalizeRule) },
    map: { on: r.map?.on === true },
    scale: clamp(r.scale, 0.5, 8, 1),
  };
}

/** The old Vitals page kept its two options under `msclassic.vitals.v1`; carry them over once. */
export const fromOldVitals = (old) => normalize({ vitals: { windowMs: old?.windowMs, sprites: old?.sprites } });
