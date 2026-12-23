// Count trade-related info flags on every item and equip (read-only). Writes a JSON summary to stdout.
// Flags: tradeBlock, equipTradeBlock (untradeable after equipping/using), tradeAvailable (scissors/karma), accountSharable,
// accountShareTag, sharableOnce, notSale, cash, only, quest, timeLimited, cashTradeBlock.
import { fileURLToPath } from 'node:url';
import { GameFiles } from './sprites-lib.mjs';
import { readdirSync, existsSync, appendFileSync } from 'node:fs';

const DATA = 'C:/Nexon/Library/maplestorycw/appdata/Data';
const LOG = fileURLToPath(new URL('../../../../../data/logs/wz-hud.log', import.meta.url));
const log = m => appendFileSync(LOG, `[${new Date().toISOString()}] scan-trade-flags: ${m}\n`);
const FLAGS = ['tradeBlock', 'equipTradeBlock', 'tradeAvailable', 'accountSharable', 'accountShareTag', 'sharableOnce', 'notSale', 'cash', 'only', 'quest', 'timeLimited', 'cashTradeBlock', 'karmaRate', 'exTime'];
const gf = new GameFiles(DATA);
const dirs = ['Item/Cash', 'Item/Consume', 'Item/Etc', 'Item/Install', 'Item/Special', 'Item/Pet'];
for (const d of readdirSync(DATA + '/Character', { withFileTypes: true })) if (d.isDirectory() && !/^(Hair|Face|_Canvas|Afterimage)$/.test(d.name) && existsSync(`${DATA}/Character/${d.name}`)) dirs.push('Character/' + d.name);
const out = { counts: {}, combos: {}, cashCounts: {}, examples: {}, items: 0, cashItems: 0 };
for (const dir of dirs) {
  let n = 0;
  for (const { w, path, offset } of gf.images(dir)) {
    let tree; try { tree = w.parseImage(offset); } catch { continue; }
    const each = (id, info) => {
      if (!info || typeof info !== 'object') return;
      out.items++; n++;
      const cash = !!info.cash;
      if (cash) out.cashItems++;
      const on = FLAGS.filter(f => info[f] != null && info[f] !== 0 && f !== 'cash');
      for (const f of on) {
        out.counts[f] = (out.counts[f] || 0) + 1;
        if (cash) out.cashCounts[f] = (out.cashCounts[f] || 0) + 1;
        (out.examples[f] ??= []).length < 5 && out.examples[f].push(Number(id));
      }
      const key = (cash ? 'cash+' : '') + (on.join('+') || 'none');
      out.combos[key] = (out.combos[key] || 0) + 1;
    };
    if (tree.info) each(path.replace(/[.]img$/, ''), tree.info);            // equips: one .img per item
    else for (const [id, v] of Object.entries(tree)) if (v && typeof v === 'object' && !v._type) each(id, v.info);
  }
  log(`${dir}: ${n} items`);
  gf.dropCache();
}
console.log(JSON.stringify(out, null, 1));
