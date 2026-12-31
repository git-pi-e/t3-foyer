// Draws the open menu and its submenus, each level in the browser's top layer. The level where something was lit last has the keyboard.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type PointerEvent } from "react";

import { Icon } from "../../../../ui/kit";
import { useBoard, useCanvas } from "../context";
import { clamp } from "../geometry";
import type { MenuEntry, MenuItem, MenuState, Point } from "../types";

/** A submenu with more rows than this has a filter. */
const SHORT = 7;
const EDGE = 8;
/** How long the pointer rests on a row before it takes over from an open submenu. */
const REST = 300;
/** Shorter steps of the pointer say nothing about where it is going. */
const STEP = 5;

const isItem = (entry: MenuEntry | undefined): entry is MenuItem => entry !== undefined && entry !== "line";
const leads = (entry: MenuEntry | undefined) => isItem(entry) && entry.items !== undefined && !entry.disabled;
const found = (entries: ReadonlyArray<MenuEntry>, find: string) =>
  find === "" ? entries : entries.filter((entry) => isItem(entry) && entry.label.toLowerCase().includes(find.toLowerCase()));

/** The next row that is no line, around the end. */
function step(rows: ReadonlyArray<MenuEntry>, from: number, by: 1 | -1): number {
  const start = from < 0 && by < 0 ? 0 : from;
  for (let count = 1; count <= rows.length; count += 1) {
    const next = (start + by * count + rows.length * 2) % rows.length;
    if (isItem(rows[next])) return next;
  }
  return -1;
}

/** Whether the pointer is on its way into an open submenu. */
function headsFor(from: Point, to: Point, { left, right, top, bottom }: DOMRect): boolean {
  const edge = left >= from.x ? left : right;
  const share = (edge - to.x) / (to.x - from.x);
  const y = to.y + (to.y - from.y) * share;
  return share > 0 && y >= top - EDGE && y <= bottom + EDGE;
}

/** At the pointer, or beside the row it belongs to, and never off the window. */
function put(menu: HTMLElement, from: Point | HTMLElement) {
  const { offsetWidth: width, offsetHeight: height } = menu;
  const most = { x: window.innerWidth - width - EDGE, y: window.innerHeight - height - EDGE };
  let { x, y } = from instanceof HTMLElement ? { x: 0, y: 0 } : from;
  if (from instanceof HTMLElement) {
    const row = from.getBoundingClientRect();
    const beside = from.parentElement!.getBoundingClientRect();
    x = beside.right - 2 <= most.x ? beside.right - 2 : beside.left - width + 2;
    y = row.top - 6;
  }
  menu.style.left = `${clamp(x, EDGE, Math.max(EDGE, most.x))}px`;
  menu.style.top = `${clamp(y, EDGE, Math.max(EDGE, most.y))}px`;
}

function Row({ entry: { label, icon, hint, checked, disabled, items }, ...rest }: { readonly entry: MenuItem } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      tabIndex={-1}
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      aria-disabled={Boolean(disabled) || undefined}
      aria-haspopup={items ? "menu" : undefined}
      title={typeof disabled === "string" ? disabled : undefined}
      {...rest}
    >
      {icon ? <Icon name={icon} size={16} /> : <i />}
      <span className="fc-cut">{label}</span>
      {hint ? <small className="fc-cut">{hint}</small> : null}
      {checked ? <Icon name="check" size={14} /> : null}
      {items ? <Icon name="right" size={12} /> : null}
    </button>
  );
}

interface LevelProps {
  readonly entries: ReadonlyArray<MenuEntry>;
  /** Where it opens, or the id of the row it opens beside. */
  readonly from: Point | string;
  /** Opened with a key, so its first row is lit. */
  readonly byKey?: boolean;
  /** Closes this level. */
  readonly onBack: () => void;
  readonly onDone: () => void;
}

function Level({ entries, from, byKey = false, onBack, onDone }: LevelProps) {
  const id = useId();
  const [row, setRow] = useState(() => (byKey ? step(entries, -1, 1) : -1));
  const [find, setFind] = useState("");
  /** What opened the submenu of the lit row, or null while there is none. */
  const [opener, setOpener] = useState<"key" | "pointer" | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const trail = useRef<Point | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const isSub = typeof from === "string";
  const filters = isSub && entries.length > SHORT;
  const rows = found(entries, find);
  const lit = row < 0 ? undefined : `${id}-${row}`;
  const inside = opener && isItem(rows[row]) ? rows[row].items?.() : undefined;

  const focus = () => (field.current ?? menu.current)?.focus({ preventScroll: true });
  const light = (next: number, by: typeof opener = null) => {
    clearTimeout(timer.current);
    setRow(next);
    setOpener(by);
    focus();
  };
  const choose = (index: number, by: "key" | "pointer") => {
    const entry = rows[index];
    if (!isItem(entry) || entry.disabled) return;
    if (entry.items) return light(index, by);
    onDone();
    entry.run?.();
  };
  const back = () => (inside ? light(row) : onBack());

  useLayoutEffect(() => {
    const element = menu.current!;
    element.showPopover();
    put(element, isSub ? document.getElementById(from)! : from);
    // The keys stay with the level before it until the pointer has reached this one.
    if (!isSub || byKey || filters) focus();
    return () => clearTimeout(timer.current);
    // The place is only for the moment it opens. A filter that makes the list shorter must not move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    if (lit) document.getElementById(lit)?.scrollIntoView({ block: "nearest" });
  }, [lit]);

  const point = ({ clientX: x, clientY: y }: PointerEvent, index: number) => {
    const last = trail.current;
    const isStep = last === null || Math.hypot(x - last.x, y - last.y) >= STEP;
    if (isStep) trail.current = { x, y };
    if (index === row && (inside || !leads(rows[index]))) return clearTimeout(timer.current);
    const take = () => light(index, leads(rows[index]) ? "pointer" : null);
    const submenu = inside && menu.current?.nextElementSibling;
    if (!submenu || (isStep && last && !headsFor(last, { x, y }, submenu.getBoundingClientRect()))) return take();
    clearTimeout(timer.current);
    timer.current = setTimeout(take, REST);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const typing = find !== "";
    const keys: Readonly<Record<string, (() => void) | false>> = {
      ArrowDown: () => light(step(rows, row, 1)),
      ArrowUp: () => light(step(rows, row, -1)),
      ArrowRight: !typing && leads(rows[row]) && (() => light(row, "key")),
      ArrowLeft: !typing && (isSub || inside !== undefined) && back,
      Escape: back,
      Enter: () => choose(row, "key"),
      " ": !typing && (() => choose(row, "key")),
      Tab: () => {},
    };
    const act = keys[event.key];
    if (!act) return;
    event.preventDefault();
    act();
  };
  const onFind = (text: string) => {
    setFind(text);
    light(text === "" ? -1 : 0);
  };

  return (
    <>
      <div ref={menu} popover="manual" role="menu" tabIndex={-1} className="ctx" data-own aria-activedescendant={lit} onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
        {filters ? (
          <input ref={field} type="text" className="fc-field" placeholder="Filter" aria-label="Filter this list" aria-activedescendant={lit} value={find} onChange={({ target }) => onFind(target.value)} />
        ) : null}
        {rows.map((entry, index) =>
          isItem(entry) ? (
            <Row
              key={index}
              id={`${id}-${index}`}
              entry={entry}
              data-lit={index === row || undefined}
              aria-expanded={entry.items && index === row && inside !== undefined}
              onPointerMove={(event) => point(event, index)}
              onClick={() => choose(index, "pointer")}
            />
          ) : (
            <hr key={index} />
          ),
        )}
        {rows.length === 0 ? <p>Nothing found</p> : null}
      </div>
      {inside ? <Level key={`${row} ${opener}`} entries={inside} from={`${id}-${row}`} byKey={opener === "key"} onBack={() => light(row)} onDone={onDone} /> : null}
    </>
  );
}

function Menu({ menu: { at, entries } }: { readonly menu: MenuState }) {
  const { menus, actions } = useCanvas();
  const room = useRef<HTMLDivElement>(null);
  /** A press or a wheel outside closes it, and so does a window that loses the focus. */
  useEffect(() => {
    const ending = new AbortController();
    const outside = ({ type, target }: Event) => {
      // Elements also lose the focus, and that says nothing about the window.
      if (type === "blur" ? target === window : !room.current?.contains(target as Node)) menus.close();
    };
    for (const name of ["pointerdown", "wheel", "blur"]) {
      window.addEventListener(name, outside, { capture: true, passive: true, signal: ending.signal });
    }
    return () => ending.abort();
  }, [menus]);
  const close = () => {
    menus.close();
    actions.focus();
  };
  return (
    <div ref={room}>
      <Level entries={entries} from={at} onBack={close} onDone={close} />
    </div>
  );
}

export function MenuView() {
  const menu = useBoard(({ ui }) => ui.menu);
  // A menu opened over another one starts anew.
  return menu ? <Menu key={`${menu.at.x} ${menu.at.y}`} menu={menu} /> : null;
}
