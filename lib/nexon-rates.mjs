// "Mystery Fashion Crate Rates" posts on nexon.com/maplestory/general-post/<id> list every item of a crate with its rate ("Item Name<TAB>Rate").
export function parseRatesPage(text, { url = null } = {}) {
  const lines = String(text).split("\n").map((l) => l.trim());
  const at = lines.findIndex((l) => /^Item Name\s+Rate$/.test(l));
  if (at < 0) return null;
  const title = lines.find((l, i) => i > lines.findIndex((x) => x === "GENERAL POST") && /RATES$/.test(l)) || lines.find((l) => /RATES$/.test(l)) || null;
  const crate = (lines.find((l) => /^[A-Za-z' ]+Crate:$/.test(l)) || "").replace(/:$/, "") || null;
  const prices = [...String(text).matchAll(/Price \((\d+)\): ([\d,]+) NX(?: ([\d,]+) NX)?/g)].map((m) => ({ qty: Number(m[1]), amount: Number((m[3] || m[2]).replace(/,/g, "")), was: m[3] ? Number(m[2].replace(/,/g, "")) : null }));
  const items = [];
  for (let i = at + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(.+?)\s+([\d.]+)%$/);
    if (m) items.push({ name: m[1].trim(), rate: Number(m[2]) / 100 }); else if (/^[\d.]+%$/.test(lines[i])) break;
  }
  return { url, title, crate, prices, items, total: Math.round(items.reduce((a, x) => a + x.rate, 0) * 10000) / 10000 };
}
