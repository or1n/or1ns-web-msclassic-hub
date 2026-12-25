// The hub's data folder also holds private files (device tokens, refused request bodies, queued bug reports, screen frames).
// A page may only read the folders listed here; a new folder is private until it is added.
import { posix } from "node:path";

const PUBLIC = /^(icons|sprites|game|knowledge|workbook)\//;

/** True when /data/<rel> may be sent to a page. rel is the part after "/data/". */
export const dataServable = (rel) => {
  const clean = posix.normalize(String(rel).split(String.fromCharCode(92)).join("/")).replace(/^\/+/, "");
  return PUBLIC.test(clean);
};
