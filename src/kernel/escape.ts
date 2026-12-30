// In T3, Escape stops the running agent, unless one of T3's own layers is open to take the key.
// T3 does not know Foyer's layers, so the press that closes one would also stop the agent behind it.

// A dropdown that Foyer draws gets the key as well, where the browser can draw one.
const DROPDOWN = globalThis.CSS?.supports?.("selector(select:open)") ? ", select:open" : "";
const FOYER_LAYER = `.fy-dialog[open], .fy-mark[open], .fy-popover:popover-open${DROPDOWN}`;
/** A layer of T3's own that opened inside a Foyer dialog, such as a picture of a document made large. */
export const T3_LAYER_INSIDE = '.fy-dialog[open] :is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])';

/** Keeps Escape from stopping an agent while a part of Foyer is in front. */
export function guardEscape() {
  // The browser closes these by itself, and nothing in T3 below them should hear the key.
  const early = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !document.querySelector(FOYER_LAYER)) return;
    // T3 closes its own layer with this key, and with one open it leaves the agent alone.
    if (!document.querySelector(T3_LAYER_INSIDE)) event.stopPropagation();
  };
  // A Foyer page hides the chat but not T3's sidebar, which also uses Escape, to undo a rename for one.
  // So everything inside T3 goes first. Only then is the key marked as used, which T3 respects.
  const late = (event: KeyboardEvent) => {
    const behindPage = document.documentElement.dataset.foyerPage !== undefined;
    if (event.key === "Escape" && behindPage && !document.querySelector("dialog#t3-fleet[open]")) event.preventDefault();
  };
  window.addEventListener("keydown", early, true);
  document.addEventListener("keydown", late);
  return () => {
    window.removeEventListener("keydown", early, true);
    document.removeEventListener("keydown", late);
  };
}
