// The chosen category, kept in step with T3's own project filter.
// T3 filters and draws the threads, so each row keeps its status, its menu and its shortcuts.
import { useEffect } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { categoryStep, filterKeys, inCategory } from "../../core/model";
import { setUi, useUi } from "../../core/ui-state";
import { useProjectFilter } from "../../host/projectFilter";

const KEY = "foyer:category:v1";

/** The category and its part of the filter. T3 keeps its filter for each window and over a restart, and so does this. */
function load(): { readonly id: string; readonly keys: ReadonlyArray<string> } {
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? window.localStorage.getItem(KEY) ?? "null");
    const { id, keys } = (saved ?? {}) as { id?: unknown; keys?: unknown };
    if (typeof id === "string" && Array.isArray(keys) && keys.length > 0) return { id, keys: keys.filter((key) => typeof key === "string") };
  } catch {
    // Without it the filter stays, and T3's own chip shows it.
  }
  return { id: "", keys: [] };
}

let applied = load();
setUi({ category: applied.id });

function store(storages: () => ReadonlyArray<Storage>) {
  try {
    for (const storage of storages()) storage.setItem(KEY, JSON.stringify(applied));
  } catch {
    // It then lasts until the window closes.
  }
}

// From here on this window goes its own way, also without a category. Otherwise a reload would bring in the other window's.
store(() => [window.sessionStorage]);

function remember(id: string, keys: ReadonlyArray<string>) {
  applied = { id, keys };
  store(() => [window.sessionStorage, window.localStorage]);
}

export function useCategory() {
  const config = useConfig();
  const { projects } = useWorkspace();
  const { category } = useUi();
  const filter = useProjectFilter();
  const keysOf = (id: string) =>
    filter === null || id === ""
      ? []
      : filterKeys(filter.groups, inCategory(projects, config, id).flatMap(({ project }) => project.members.map(({ ref }) => ref)));
  /** `own` is the category's part of the filter, and T3's can hold more. */
  const choose = (id: string, own = keysOf(id), keys = own) => {
    remember(id, own);
    setUi({ category: id });
    filter?.set(keys);
  };
  /** For a person's own choice. T3 starts another list at its top as well. */
  const pick = (id: string) => {
    choose(id);
    for (let node = document.querySelector('[data-slot="sidebar-content"]'); node; node = node.parentElement) if (node.scrollTop > 0) node.scrollTop = 0;
  };
  return { category, categories: config.categories, filter, keysOf, choose, pick };
}

let stepper: ((direction: 1 | -1) => void) | null = null;
/** For the keyboard, which has no place in the sidebar. Does nothing while the categories are off. */
export const stepCategory = (direction: 1 | -1) => stepper?.(direction);

export function useStepper(step: (direction: 1 | -1) => void) {
  useEffect(() => {
    stepper = step;
    return () => {
      if (stepper === step) stepper = null;
    };
  });
}

/** Asked for once in the sidebar and handed on, because each call goes through all projects again. */
export type CategoryState = ReturnType<typeof useCategory>;

/** The category before or after the one that is on, with All as the first. */
export function useCategorySteps({ category, categories, pick }: CategoryState) {
  const row = ["", ...categories.map(({ id }) => id)];
  const after = (direction: 1 | -1) => row[row.indexOf(category) + direction];
  const step = (direction: 1 | -1) => {
    const next = after(direction);
    if (next !== undefined) pick(next);
  };
  return { has: (direction: 1 | -1) => after(direction) !== undefined, step };
}

/** Follows changes from either side: a project that joins the category, and a filter chosen in T3. */
export function useCategorySync({ category, categories, filter, keysOf, choose }: CategoryState) {
  useEffect(() => {
    if (filter === null || category === "") return;
    const step = categoryStep({
      set: applied.keys,
      current: filter.keys,
      wanted: categories.some(({ id }) => id === category) ? keysOf(category) : null,
      loaded: filter.groups.map(({ key }) => key),
      ready: filter.ready,
    });
    if (step === "leave") {
      remember("", []);
      setUi({ category: "" });
    } else if (step === "clear") choose("");
    else if (step !== null) choose(category, step.own, step.filter);
  });
}
