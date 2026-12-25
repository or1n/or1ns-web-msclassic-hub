// Old /hub/ addresses map to the app's own path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { oldHubTarget } from "./app-paths.mjs";

test("old addresses go to their app, the query is kept", () => {
  assert.equal(oldHubTarget("", false), "/wiki/");
  assert.equal(oldHubTarget("index.html", false), "/wiki/");
  assert.equal(oldHubTarget("item.html", false, "?id=5"), "/wiki/item.html?id=5");
  assert.equal(oldHubTarget("maple-watch.html", true), "/maple-watch/");
  assert.equal(oldHubTarget("js/capture.mjs", true), "/maple-watch/js/capture.mjs");
  assert.equal(oldHubTarget("/evil.example", false), "/wiki//evil.example", "never leaves this server");
});
