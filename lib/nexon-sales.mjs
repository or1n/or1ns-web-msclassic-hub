// Reads a nexon.com/maplestory "Classic World Cash Shop Update" news page (its visible text) into sales: title, UTC period, prices, duration, and for
// Mystery Fashion Crates every outfit set it can give. Pages carry the release and end dates of each crate; items from a crate stay in the game for good.
const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
function parseWhen(s, year) {
  const m = String(s).match(/([A-Za-z]+)\s+(\d{1,2})(?:,\s*(\d{4}))?(?:\s+(\d{1,2}):(\d{2})\s*(AM|PM))?/);
  if (!m || MONTHS[m[1].toLowerCase()] == null) return null;
  let h = m[4] ? Number(m[4]) % 12 + (m[6] === "PM" ? 12 : 0) : 0;
  const d = new Date(Date.UTC(Number(m[3]) || year, MONTHS[m[1].toLowerCase()], Number(m[2]), h, m[5] ? Number(m[5]) : 0));
  return d.toISOString().slice(0, 16) + "Z" + (m[4] ? "" : "~");   // "~": only the day was given (the start or end of a maintenance)
}
function period(line, year) {
  const t = line.replace(/^UTC:\s*/, "").replace(/\(End of Maintenance\)|\(Start of Maintenance\)/g, "").replace(/^[A-Za-z]+day,\s*/, "");
  const [a, b] = t.split(/\s+-\s+/).map((x) => x.replace(/^[A-Za-z]+day,\s*/, "").trim());
  return { start: parseWhen(a, year), end: b ? parseWhen(b, year) : null };
}
const nx = (s) => Number(String(s).replace(/[^\d]/g, ""));
function itemsOf(par) {
  const body = par.replace(/\s*(All|Both|Item|Both items|All non-ring items|All items) (items )?(are|is) [Dd]yeable\.?$/, "").replace(/\.$/, "");
  const keep = body.replace(/Moon and Sun/g, "MoonSun").replace(/Blue or Red/g, "BlueorRed");
  return keep.split(/,\s*(?:and\s+)?|\s+and\s+/).map((x) => x.replace(/^and\s+/, "").replace(//g, " ").replace(//g, " and ").trim()).filter((x) => x && !/dyeable|excluding|^all |^both |^item is/i.test(x));
}
export function parseSalePage(text, { url = null } = {}) {
  const lines = String(text).split("\n").map((l) => l.trim());
  const posted = lines.find((l) => /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(l));
  const year = posted ? Number(posted.slice(-4)) : new Date().getUTCFullYear();
  const sales = []; let cur = null, inList = false, section = "current";
  const isHead = (l, next) => /^[A-Z0-9][A-Z0-9 '&.,:!-]{5,}$/.test(l) && !/^(NEWS|CHECK OUT|ALL|GENERAL|UPDATE|SALE|EVENTS|COMMUNITY|MAINTENANCE|CLASSIC|ONGOING SALES|SALES ENDING THIS WEEK)$/.test(l) && /^(UTC:|Ongoing Sale|Available in)/.test(next || "");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l === "ONGOING SALES") { section = "ongoing"; continue; }
    if (l === "SALES ENDING THIS WEEK") { section = "ending"; continue; }
    if (isHead(l, lines.slice(i + 1).find(Boolean))) { cur = { title: l, section, start: null, end: null, ongoing: false, prices: [], duration: null, sets: [], notes: [], url }; sales.push(cur); inList = false; continue; }
    if (!cur) continue;
    if (/^UTC:/.test(l)) { Object.assign(cur, period(l, year)); continue; }
    if (/^Ongoing Sale$/.test(l)) { cur.ongoing = true; continue; }
    const pm = l.match(/^Price(?: \((\d+)\))?:?\s*(.+)$/);
    if (pm) { const nums = [...pm[2].matchAll(/([\d,]+)\s*(NX|Aurora Stamps)/g)]; if (nums.length) cur.prices.push({ qty: pm[1] ? Number(pm[1]) : 1, currency: nums[0][2], amount: nx(nums[nums.length - 1][1]), was: nums.length > 1 ? nx(nums[0][1]) : null }); continue; }
    const dm = l.match(/^Duration: (.+)$/); if (dm) { cur.duration = dm[1]; continue; }
    if (/contains one random equip item|below list:?$|^Check out the special outfits/.test(l)) { inList = true; continue; }
    if (inList) {
      if (/^(See all the reward rates|MFC items|Weapon Cover|Check out|Any unwanted)/.test(l)) { inList = /^(Weapon Cover|Check out)/.test(l); if (!inList) continue; }
      if (l && /\.$/.test(l) && /Dyeable|,/.test(l) && !/can be equipped|can only be/.test(l)) { const it = itemsOf(l); if (it.length) cur.sets.push(it); continue; }
      if (/can be equipped|can only be/.test(l)) { cur.notes.push(l); continue; }
    }
  }
  return sales.map((s) => ({ ...s, crate: /crate/i.test(s.title) && s.sets.length > 0 }));
}
