// One watcher for everything in Foyer that follows T3's theme.
// T3 changes a theme through the root's attributes and through the style sheets in the head.
// Much else is written to the same two places all day, and none of that is worth reading forty colours for.

/** The sheet that the theme guard writes itself. */
export const GUARD_SHEET = "foyer-theme-guard";

/** Marks on the root that come and go with pages, menus and dialogs, and never change a colour. */
const QUIET_MARKS = new Set(["data-foyer-page", "data-foyer-peek", "data-foyer-tone", "data-base-ui-scroll-locked"]);
/** Inline styles that Foyer's settings and every scroll lock write. */
const QUIET_STYLES = /^(--fy-|overflow|scrollbar-gutter|scroll-behavior|overscroll-behavior)/;

const themePart = (style: string | null) =>
  (style ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !QUIET_STYLES.test(part))
    .join(";");

const isSheet = (node: Node | null) =>
  node instanceof HTMLStyleElement ? node.id !== GUARD_SHEET : node instanceof HTMLLinkElement && node.relList.contains("stylesheet");

function changesTheme(record: MutationRecord): boolean {
  if (record.type === "attributes") {
    const name = record.attributeName ?? "";
    if (QUIET_MARKS.has(name)) return false;
    return name !== "style" || themePart(record.oldValue) !== themePart(document.documentElement.getAttribute("style"));
  }
  // Text in a style sheet, or a sheet that comes or goes. The window's title and the tab's icon are in the head as well.
  const owner = record.target.nodeType === Node.TEXT_NODE ? record.target.parentNode : record.target;
  return isSheet(owner) || [...record.addedNodes, ...record.removedNodes].some(isSheet);
}

const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;
let frame = 0;

function tell() {
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` once per frame in which the theme may have changed, until the returned function is called. */
export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  if (observer === null) {
    observer = new MutationObserver((records) => {
      if (!records.some(changesTheme)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tell);
    });
    observer.observe(document.documentElement, { attributes: true, attributeOldValue: true });
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(frame);
  };
}
