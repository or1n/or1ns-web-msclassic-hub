// Saved stat filters (ROADMAP D1): the list of { name, filter } a person keeps, stored on the hub per profile so Sin Builder, Market and the extension panel share it.
// Versioned JSON in the preference store (key "filters.<profile>"). The filter shape is checked here with the same maths as the pages (shared/js/stat-filter.mjs),
// so a stored filter can never hold an unknown stat or operator. Newest write wins; a list is capped at 50 filters of 12 rules.
import { normalizeFilter, savedFilters } from "../../../../shared/js/stat-filter.mjs";
import { getPref as fileGet, setPref as fileSet } from "./prefs-file.mjs";

export const FILTERS_VERSION = 1;
export const MAX_FILTERS = 50;
import { cleanProfile as scopeProfile } from "./profile-scope.mjs";
export const cleanProfile = scopeProfile;   // T13: in cookie mode the request's own random id, else the cleaned name
const key = (profile) => `filters.${profile}`;

/** Validates a posted list: every entry gets a trimmed name (1-60 chars) and a normalised filter; duplicates by name keep the last. @returns {{ name: string, filter: any }[]} */
export function cleanSaved(raw) {
  const list = savedFilters.normalize(Array.isArray(raw) ? raw.slice(0, MAX_FILTERS * 2) : []);
  const byName = new Map(list.map((s) => [s.name, s]));
  return [...byName.values()].filter((s) => s.filter.rules.length).slice(0, MAX_FILTERS);
}

/** @param {{ get?: (k: string) => any, set?: (k: string, v: any) => void, now?: () => number }} [io] */
export function createFilterStore({ get = fileGet, set = fileSet, now = () => Date.now() } = {}) {
  return {
    read(profile) {
      const rec = get(key(profile));
      const v = rec?.value;
      return { v: FILTERS_VERSION, updated_at: rec?.updated_at ?? null, saved: v && v.v <= FILTERS_VERSION ? cleanSaved(v.saved) : [] };
    },
    write(profile, saved) {
      const clean = cleanSaved(saved);
      set(key(profile), { v: FILTERS_VERSION, saved: clean });
      return { v: FILTERS_VERSION, updated_at: new Date(now()).toISOString(), saved: clean };
    },
  };
}
export { normalizeFilter };
