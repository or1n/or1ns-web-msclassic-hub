// The one screen share of Maple Watch. The Buffs reader owns the picker (getDisplayMedia); every other reader gets the same stream here
// and works on its own copy of the track. No reader asks for a second share.
const subs = new Set(); let current = null;
export const shareBus = {
  get stream() { return current; },
  /** Called by the owner of the share: a MediaStream when sharing starts, null when it ends. */
  set(stream) { current = stream; for (const fn of [...subs]) fn(stream); },
  /** Listen; the listener is called at once when a share is already running. Returns the stop function. */
  on(fn) { subs.add(fn); if (current) fn(current); return () => subs.delete(fn); },
  /** A reader that has no picker asks the owner to open it. */
  ask: { share: () => {}, stop: () => {} },
};
