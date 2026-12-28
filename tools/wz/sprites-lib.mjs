// Shared helpers for the sprite extractor: open game files (read-only), follow canvas
// links (_inlink / _outlink / UOL) to the canvas that holds the pixels, walk canvases.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { WzFile, getPath } from './wz-reader.mjs';

export class GameFiles {
  constructor(dataDir) {
    this.data = dataDir.replace(/[/]$/, '');
    this.wzCache = new Map();
    this.imgCache = new Map();
    this.filesRead = new Set();
    this.version = null;
  }

  // Every X_NNN.wz data file in a folder (relative to the data dir).
  dataFiles(dir) {
    const abs = join(this.data, dir);
    return existsSync(abs) ? readdirSync(abs).filter(f => /_[0-9]{3}[.]wz$/.test(f)).map(f => `${dir}/${f}`) : [];
  }

  wz(rel) {
    if (!this.wzCache.has(rel)) {
      const w = new WzFile(join(this.data, rel));
      this.version = w.detectVersion();
      /** @type {any} */ (w).index = new Map(w.listImages().map(i => [i.path, i.offset]));
      this.wzCache.set(rel, w);
      this.filesRead.add(rel);
    }
    return this.wzCache.get(rel);
  }

  // Every .img in a folder's data files: [{ w, path, offset, file }].
  images(dir) {
    const out = [];
    for (const f of this.dataFiles(dir)) { const w = this.wz(f); for (const [path, offset] of w.index) out.push({ w, path, offset, file: f }); }
    return out;
  }

  // Parsed .img from a folder (cached): { buf, tree, file } or null.
  parse(dir, img) {
    const key = dir + '|' + img;
    if (!this.imgCache.has(key)) {
      let r = null;
      for (const f of this.dataFiles(dir)) {
        const w = this.wz(f);
        if (w.index.has(img)) { r = { buf: w.buf, tree: w.parseImage(w.index.get(img)), file: f }; break; }
      }
      this.imgCache.set(key, r);
    }
    return this.imgCache.get(key);
  }

  dropCache() { this.imgCache.clear(); this.wzCache.clear(); }

  // Canvas node inside source { buf, tree } -> { buf, px, node, link } with real pixels, or null.
  // _inlink is a path from the root of the same .img; _outlink is "Dir/Sub/X.img/path".
  resolve(src, node, depth = 0) {
    if (!node || depth > 10) return null;
    if (node._type === 'UOL') return null;
    if (node._inlink) {
      const n = getPath(src.tree, node._inlink);
      return n ? this.resolve(src, n, depth + 1) : null;
    }
    if (node._outlink) {
      const m = node._outlink.match(/^(.*?)[/]([^/]+[.]img)[/](.*)$/);
      if (!m) return null;
      const r = this.parse(m[1], m[2]);
      const n = r && getPath(r.tree, m[3]);
      const res = n ? this.resolve(r, n, depth + 1) : null;
      return res && { ...res, link: node._outlink };
    }
    return node._px ? { buf: src.buf, px: node._px, node } : null;
  }
}

// What the character preview needs from a canvas: joint points relative to its origin ({ name: [x, y] }) and its layer name.
export function partFields(node, pixelNode) {
  const map = node.map ?? pixelNode?.map, z = node.z ?? pixelNode?.z;
  const out = {};
  if (map) out.map = Object.fromEntries(Object.entries(map).filter(([, v]) => Number.isFinite(v?.x) && Number.isFinite(v?.y)).map(([k, v]) => [k, [v.x, v.y]]));
  if (z != null) out.z = String(z);
  return out;
}

// Follow a UOL: its path is relative to the folder holding the UOL node.
export function resolveUol(tree, baseParts, path) {
  const parts = [...baseParts];
  for (const p of path.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
  let n = tree;
  for (const p of parts) n = n?.[p];
  return n;
}

// Visit every canvas under node: fn(pathParts, canvasNode, viaUol). UOLs that point at a
// canvas are visited too (an animation frame is often a UOL to an earlier frame).
export function walkCanvases(tree, node, fn, path = []) {
  for (const [k, v] of Object.entries(node || {})) {
    if (!v || typeof v !== 'object') continue;
    const p = [...path, k];
    if (v._type === 'Canvas') fn(p, v, false);
    else if (v._type === 'UOL') {
      const t = resolveUol(tree, path, v.path);
      if (t?._type === 'Canvas') fn(p, t, true);
    } else if (!v._type) walkCanvases(tree, v, fn, p);
  }
}

// Numbered frames of an animation node: [{ index, node, viaUol }], in order.
export function frames(tree, node, path) {
  const out = [];
  for (const [k, v] of Object.entries(node || {})) {
    if (!/^[0-9]+$/.test(k) || !v) continue;
    if (v._type === 'Canvas') out.push({ index: Number(k), node: v });
    else if (v._type === 'UOL') { const t = resolveUol(tree, path, v.path); if (t?._type === 'Canvas') out.push({ index: Number(k), node: t, viaUol: true }); }
  }
  return out.sort((a, b) => a.index - b.index);
}

// Character colour rules (from the id).
// Hair: last digit is the colour (30000..30007 = one style in 8 colours); base style = id - colour.
// Face: hundreds digit is the colour (20000, 20100, ... 20800); base face = id - colour*100.
// Skin: body 2000+n and head 12000+n, n = skin colour index.
export const hairColour = id => id % 10;
export const hairBase = id => id - (id % 10);
export const faceColour = id => Math.floor(id / 100) % 10;
export const faceBase = id => id - faceColour(id) * 100;
export const skinColour = id => id % 1000;

// Monsters and NPCs with info/link have no pixels of their own: the game draws the linked one. [id, idWithThePicture] for every
// id without a picture whose link chain ends at one that has.
export function linkedPictures(links, hasPicture) {
  const out = [];
  for (const id of Object.keys(links).map(Number)) {
    if (hasPicture(id)) continue;
    const seen = new Set([id]);
    for (let to = Number(links[id]); to && !seen.has(to); to = Number(links[to])) {
      if (hasPicture(to)) { out.push([id, to]); break; }
      seen.add(to);
    }
  }
  return out;
}

// Safe file-name part (Windows reserved names get a leading underscore).
export function safeName(s) {
  const t = String(s).replace(/[^A-Za-z0-9_.-]/g, '_') || '_';
  return /^(con|prn|aux|nul|com[0-9]|lpt[0-9])([.]|$)/i.test(t) ? '_' + t : t;
}

// The folders under data/sprites that extract-sprites writes. Everything else there (hud, keycaps, countdown, ui-atlas,
// hand-made sources) belongs to other tools and must survive a run.
export const OWNED_DIRS = ['ui', 'effect', 'character', 'items', 'mobs', 'npcs', 'skills', 'map'];
const phaseOf = (file) => { const d = file.split('/')[0]; return d === 'effect' ? 'ui' : d; };

// A --only run keeps what the previous manifest holds for the phases it did not run.
export function mergeManifest(prev, next, only) {
  if (!only || !prev?.entries) return next;
  const entries = [...prev.entries.filter((e) => !only.has(phaseOf(e.file))), ...next.entries];
  const byCategory = {};
  for (const e of entries) { const c = (byCategory[e.category] ??= { files: 0, bytes: 0 }); c.files++; c.bytes += e.bytes; }
  const keep = (phase, key) => (only.has(phase) ? next[key] : prev[key]);
  return {
    ...next,
    entries,
    byCategory,
    totals: { files: entries.length, bytes: entries.reduce((s, e) => s + e.bytes, 0) },
    character: keep('character', 'character'), mobLinks: keep('mobs', 'mobLinks'), npcLinks: keep('npcs', 'npcLinks'), mapReport: keep('map', 'mapReport'),
    method: { ...next.method, filesRead: [...new Set([...(prev.method?.filesRead || []), ...(next.method?.filesRead || [])])].sort() },
  };
}
