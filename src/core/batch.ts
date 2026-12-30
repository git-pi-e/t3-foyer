// Saves that can wait a moment, so that many changes in a row are written once.

/** The longest a change waits while others keep coming. */
const AT_MOST = 5_000;

/**
 * Gives a function that asks for a save, and `write` then runs once things have been quiet for `quiet` milliseconds.
 * It also runs when the window is hidden or about to go, because no timer runs after that.
 * Only for what can be read again. The one copy of something is written on the spot.
 */
export function batched(write: () => void, quiet = 1_000): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    write();
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });
  return () => {
    const now = Date.now();
    if (timer === undefined) since = now;
    clearTimeout(timer);
    timer = setTimeout(flush, Math.max(0, Math.min(quiet, since + AT_MOST - now)));
  };
}
