/** Runs work that nobody waits for once the browser has nothing better to do, and at the latest after \`within\` milliseconds. */
export function whenIdle(work: () => void, within = 5_000): void {
  if ("requestIdleCallback" in window) window.requestIdleCallback(() => work(), { timeout: within });
  else setTimeout(work, Math.min(within, 1_000));
}
