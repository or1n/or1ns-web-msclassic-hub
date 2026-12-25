// The client's text markup: #p12# (an NPC), #t2000000# (an item), #m100# (a map), #o100# (a monster) become names; the colour and
// style marks (#b #k #r #d #g #e #n) are dropped. Unknown codes keep their number so nothing is lost silently.
const SQL = { p: "SELECT name FROM game_npcs WHERE id = ?", t: "SELECT name FROM game_items WHERE game_id = ?", z: "SELECT name FROM game_items WHERE game_id = ?", m: "SELECT name FROM game_maps WHERE id = ?", o: "SELECT name FROM game_mobs WHERE id = ?" };

/** @param {any} db @param {string} text */
export function plainGameText(db, text) {
  return String(text ?? "")
    .replace(/#([ptzmo])(\d+)#/g, (_all, k, id) => db.prepare(SQL[k]).get(Number(id))?.name || id)
    .replace(/#[bkrdgen]/g, "")
    .replace(/\\r\\n|\\n/g, " ")
    .trim();
}
