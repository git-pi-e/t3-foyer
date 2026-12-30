// The category as the title of everything below it, with a dot for each one and a menu of their names.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

import { MOST_CATEGORIES, useConfig, type Category } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { inbox, movedTo } from "../../core/model";
import { Icon, isIcon, Popover, useNow } from "../../ui/kit";
import { useAsks } from "../review/asks";
import type { CategoryState } from "./category";
import { CategoryForm, CategorySettings, placeCategory } from "./CategoryEdit";

/** A pointer on its way across the dots changes nothing. */
const PEEK_AFTER = 90;
/** Letters typed closer together than this are one name. */
const TYPING = 700;
/** With two places to go, the menu and a swipe say it all. */
const FEWEST_DOTS = 3;

interface Waiting {
  /** Threads that need an answer, for each category. */
  readonly of: (id: string) => number;
  /** Those that T3 does not list now, because its filter hides them. */
  readonly outside: number;
  /** The one category they are all in, or an empty text. */
  readonly where: string;
}

/** T3 is silent about threads its filter hides, so the switch says where one of them needs an answer. */
function useWaiting(category: string, listed: ReadonlyArray<string>, hidden: ReadonlyArray<string>): Waiting {
  const config = useConfig();
  const { threads, projects } = useWorkspace();
  const now = useNow();
  const asks = useAsks(threads);
  const home = new Map(projects.flatMap(({ project }) => project.members.map(({ ref }) => [ref, config.projects[project.key]?.category ?? ""] as const)));
  const known = new Set(config.categories.map(({ id }) => id));
  const waiting = inbox(threads, config.home.days, now, asks)
    // Threads on a machine that the person hides in T3 would not show up anywhere.
    .filter(({ severity, thread }) => severity === "ask" && !hidden.includes(thread.environmentId))
    .map(({ thread }) => ({ ref: thread.projectRef, id: home.get(thread.projectRef) ?? "" }));
  const outside = waiting.filter(({ ref }) => !listed.includes(ref));
  const places = new Set(outside.map(({ id }) => id));
  const [only = ""] = places;
  return {
    of: (id) => waiting.filter((entry) => entry.id === id).length,
    outside: outside.length,
    where: places.size === 1 && only !== category && known.has(only) ? only : "",
  };
}

function Sign({ category, keepsPlace = false }: { readonly category: Category | undefined; readonly keepsPlace?: boolean }) {
  const { icon = "", colour } = category ?? {};
  if (isIcon(icon)) {
    return (
      <span className="fy-category-sign" data-colour={colour || undefined}>
        <Icon name={icon} size={16} />
      </span>
    );
  }
  // A square, because a round dot means that somebody waits.
  if (colour) return <span className="fy-category-sign fy-category-swatch" data-colour={colour} />;
  return keepsPlace ? <span className="fy-category-sign" /> : null;
}

function CategoryMenu({ state, waiting, close }: { readonly state: CategoryState; readonly waiting: Waiting; readonly close: () => void }) {
  const { category, categories, filter, pick } = state;
  // The menu makes and changes a category in its own place, so nothing else has to open.
  const [page, setPage] = useState<{ readonly change: string } | "new" | null>(null);
  // While one is dragged, the others make room for it. Nothing is saved before it is dropped.
  const [drag, setDrag] = useState<{ readonly id: string; readonly order: ReadonlyArray<string> } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const rows = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
  useEffect(() => {
    // The browser shows a ring on it only after a key, so nothing is marked for the mouse.
    if (page === null) (rows().find((row) => row.ariaChecked === "true") ?? rows()[0])?.focus({ preventScroll: true });
  }, [page]);

  const changed = typeof page === "object" ? categories.find(({ id }) => id === page?.change) : undefined;
  if (changed) return <CategorySettings category={changed} close={close} onRemoved={() => (changed.id === category ? pick("") : undefined)} />;
  if (page === "new") {
    return (
      <CategoryForm
        onAdded={(id) => {
          close();
          pick(id);
        }}
      />
    );
  }

  // Another window can take the dragged one away, and then nothing is dragged any more.
  const shown = drag && categories.some(({ id }) => id === drag.id) ? drag.order.flatMap((key) => categories.find(({ id }) => id === key) ?? []) : categories;
  // Names that have no sign beside them start where the title starts.
  const hasSigns = categories.some(({ icon = "", colour }) => isIcon(icon) || colour);
  const choose = (id: string) => {
    close();
    pick(id);
  };
  // One row is marked at a time: the one under the pointer, or after a key the one with the focus.
  const onPointerMove = (event: PointerEvent) => {
    // The browser also sends this when the menu opens under a pointer that rests.
    if (event.movementX === 0 && event.movementY === 0) return;
    delete list.current?.dataset.keys;
    if (event.pointerType === "mouse") (event.target as Element).closest("button")?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (list.current) list.current.dataset.keys = "";
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    let next: HTMLButtonElement | undefined;
    if (by !== 0 && event.altKey) {
      const id = all[at]?.dataset.category;
      if (id) placeCategory(id, Math.max(0, categories.findIndex((entry) => entry.id === id) + by));
      event.preventDefault();
      return;
    }
    if (by !== 0) next = all.at((at + by + all.length) % all.length);
    else if (event.key === "Home") next = all[0];
    else if (event.key === "End") next = all.at(-1);
    else if (event.key.length === 1 && event.key !== " " && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const last = typed.current;
      const text = (event.timeStamp - last.at < TYPING ? last.text : "") + event.key.toLowerCase();
      typed.current = { text, at: event.timeStamp };
      next = all.find((row) => row.dataset.name?.toLowerCase().startsWith(text));
    } else return;
    event.preventDefault();
    next?.focus();
  };
  return (
    <div ref={list} role="menu" aria-label="Categories" className="fy-category-menu" data-keys="" data-signs={hasSigns ? "" : undefined} data-dragging={drag ? "" : undefined} onKeyDown={onKeyDown} onPointerMove={onPointerMove}>
      <div role="none" className="fy-category-names">
        <button type="button" role="menuitemradio" aria-checked={category === "" && !filter?.keys.length} data-name="All" onClick={() => choose("")}>
          {hasSigns ? (
            <span className="fy-category-sign">
              <Icon name="squares" size={16} />
            </span>
          ) : null}
          <span>All</span>
          {category === "" && !filter?.keys.length ? <Icon name="check" size={14} /> : null}
        </button>
        {shown.map((entry, index) => {
          const { id, label } = entry;
          const isOn = category === id;
          const count = waiting.of(id);
          return (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={isOn}
              data-category={id}
              data-name={label}
              data-dragged={drag?.id === id ? "" : undefined}
              title="Drag it, or press ⌥ and an arrow key, to move it. Right-click to change it"
              draggable
              onClick={() => choose(id)}
              onContextMenu={(event) => {
                event.preventDefault();
                setPage({ change: id });
              }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                // A type of its own, so that no text field takes it for text.
                event.dataTransfer.setData("application/x-foyer-category", id);
                setDrag({ id, order: categories.map((other) => other.id) });
              }}
              onDragOver={(event) => {
                if (!drag) return;
                event.preventDefault();
                if (drag.order[index] !== drag.id) setDrag({ ...drag, order: movedTo(drag.order, drag.id, index) });
              }}
              onDrop={(event) => {
                if (!drag) return;
                event.preventDefault();
                placeCategory(drag.id, drag.order.indexOf(drag.id));
              }}
              onDragEnd={() => setDrag(null)}
            >
              {hasSigns ? <Sign category={entry} keepsPlace /> : null}
              <span>{label}</span>
              {count > 0 && !isOn ? <small>{count} waiting</small> : null}
              {isOn ? <Icon name="check" size={14} /> : null}
              <span className="fy-category-grip">
                <Icon name="grip" size={14} />
              </span>
            </button>
          );
        })}
      </div>
      {categories.length < MOST_CATEGORIES ? (
        <button type="button" role="menuitem" className="fy-category-add" onClick={() => setPage("new")}>
          {hasSigns ? (
            <span className="fy-category-sign">
              <Icon name="plus" size={14} />
            </span>
          ) : null}
          <span>New category</span>
          {hasSigns ? null : <Icon name="plus" size={14} />}
        </button>
      ) : null}
    </div>
  );
}

/**
 * The name of the category that is on, and where somebody waits for an answer.
 * The dots below say how many there are and which one this is. The pointer on a dot shows its name in the title.
 */
export function CategorySwitch({
  state,
  listed,
  root,
}: {
  readonly state: CategoryState;
  /** The projects whose threads are on screen now. */
  readonly listed: ReadonlyArray<string>;
  readonly root: RefObject<HTMLDivElement | null>;
}) {
  const { category, categories, filter, pick } = state;
  const waiting = useWaiting(category, listed, filter?.hidden ?? []);
  const [peek, setPeek] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // T3's own filter can hold other projects, and then neither All nor a category is right.
  const isOther = category === "" && (filter?.keys.length ?? 0) > 0;
  const nameOf = (id: string) => (id === "" ? "All" : (categories.find((entry) => entry.id === id)?.label ?? ""));
  const current = isOther ? null : category;
  const isPeeking = peek !== null && peek !== current;
  const seen = isPeeking ? peek : category;
  const name = isOther && !isPeeking ? "Some projects" : nameOf(seen);
  const count = isPeeking ? (peek === "" ? 0 : waiting.of(peek)) : waiting.outside;
  const place = isPeeking ? "waiting" : waiting.where ? `in ${nameOf(waiting.where)}` : "elsewhere";
  const stopPeek = () => {
    clearTimeout(timer.current);
    setPeek(null);
  };
  return (
    <div ref={root} className="fy-categories">
      <div className="fy-category-head" data-peek={isPeeking ? "" : undefined}>
        <Popover
          press
          align="start"
          className="fy-panel fy-category-panel"
          trigger={(button) => (
            <button
              type="button"
              className="fy-category-title"
              aria-haspopup="menu"
              aria-label={`Category: ${nameOf(category) && !isOther ? nameOf(category) : name}`}
              title={name.length > 18 ? name : undefined}
              data-long={name.length > 18 ? "" : undefined}
              // On its way in, the title is not where the menu has to be. A press ends the slide.
              onPointerDownCapture={(event) => {
                for (const animation of event.currentTarget.closest(".fy-category-head")?.getAnimations() ?? []) animation.finish();
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown") return;
                event.preventDefault();
                event.currentTarget.click();
              }}
              {...button}
            >
              <Sign category={categories.find(({ id }) => id === seen)} />
              <span>{name}</span>
              <Icon name="updown" size={14} />
            </button>
          )}
        >
          {(close) => <CategoryMenu state={state} waiting={waiting} close={close} />}
        </Popover>
        {count > 0 ? (
          <div className="fy-category-waiting">
            <button
              type="button"
              className="fy-outside"
              aria-label={`${count} waiting ${place}`}
              title={waiting.where ? `Waits for your answer in ${nameOf(waiting.where)}. Click to go there` : "Waits for your answer in other projects. Click to show all"}
              onClick={() => pick(waiting.where)}
            >
              {/* The words wrap to a second line, which is cut off, when there is only room for the number. */}
              <strong>{count}</strong>
              <span>{place}</span>
            </button>
          </div>
        ) : null}
      </div>
      {categories.length + 1 < FEWEST_DOTS ? null : (
        <div role="group" aria-label="Project category" className="fy-category-dots" onPointerLeave={stopPeek}>
          {["", ...categories.map(({ id }) => id)].map((id) => (
            <button
              key={id}
              type="button"
              // The title before them opens the same choice, so the Tab key need not stop at each.
              tabIndex={-1}
              aria-label={nameOf(id)}
              aria-pressed={current === id}
              data-waiting={id !== "" && current !== id && waiting.of(id) > 0 ? "" : undefined}
              onPointerEnter={(event) => {
                if (event.pointerType !== "mouse") return;
                clearTimeout(timer.current);
                timer.current = setTimeout(() => setPeek(id), peek === null ? PEEK_AFTER : 0);
              }}
              onClick={() => {
                stopPeek();
                pick(id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
