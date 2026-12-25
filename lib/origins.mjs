// Which browser origins the hub answers with CORS and lets write: the three suites' own pages and this PC's extension, nothing else.
// The extension reads the market sites and relays through its service worker (background.js), so no third-party web page needs the hub.

/**
 * @param {Set<string>} suiteOrigins origins of the suites' own pages (shared/apps.json)
 * @param {Set<string>} extensionIds ids of the extensions that may call the hub
 * @returns {(origin: string | undefined) => string | null} the origin to allow, or null
 */
export function createAllowedOrigin(suiteOrigins, extensionIds) {
  return (origin) => {
    if (!origin) return null;
    if (origin.startsWith("chrome-extension://")) return extensionIds.has(origin.slice(19)) ? origin : null;
    return suiteOrigins.has(origin) ? origin : null;
  };
}
