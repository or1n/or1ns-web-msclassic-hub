// Timers for Maple Watch that keep their pace when the tab is in the background (Chrome slows page timers there).
const t = {};
onmessage = (e) => { const { id, ms, stop } = e.data; clearInterval(t[id]); if (!stop) t[id] = setInterval(() => postMessage(id), ms); };
