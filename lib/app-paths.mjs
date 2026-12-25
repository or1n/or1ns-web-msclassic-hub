// Every app has its own path: the Wiki at /wiki/, Maple Watch at /maple-watch/. Both used to live under /hub/; those addresses redirect for good.

/** Where an old /hub/... address lives now. @param {string} rel path after "/hub/" @param {boolean} isWatch is it a Maple Watch file? @param {string} [search] "?..." */
export function oldHubTarget(rel, isWatch, search = "") {
  const app = isWatch ? "/maple-watch/" : "/wiki/";
  const path = rel === "index.html" || rel === "maple-watch.html" ? "" : rel;
  return app + path.split("/").map(encodeURIComponent).join("/") + search;
}
