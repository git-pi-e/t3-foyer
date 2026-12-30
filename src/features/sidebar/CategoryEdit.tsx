// Makes categories, fills them and changes them, right where they are used.
import { useEffect, useState, useSyncExternalStore } from "react";

import { CATEGORY_COLOURS, MOST_CATEGORIES, saveProjectNotes, updateConfig, useConfig, type Category } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { addedProject, inCategory, movedNotes, movedTo, type ProjectActivity } from "../../core/model";
import { useAddProject } from "../../host/addProject";
import { Boundary } from "../../kernel/slot";
import { Button, Icon, IconButton, Popover, toast } from "../../ui/kit";
import { ProjectIcon } from "../../ui/project-icon";

/** After T3's dialog has closed, a clone still needs a moment to become a project. */
const PATIENCE = 20_000;

interface Adding {
  readonly category: string;
  /** The checkouts there were before. */
  readonly known: ReadonlySet<string>;
  readonly phase: "asked" | "open" | "closed";
}

let adding: Adding | null = null;
const listeners = new Set<() => void>();

function setAdding(next: Adding | null) {
  adding = next;
  for (const listener of listeners) listener();
}

const useAdding = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => adding,
  );

const refsOf = (projects: ReadonlyArray<ProjectActivity>) => projects.flatMap(({ project }) => project.members.map(({ ref }) => ref));

/** Waits for the project that T3's dialog adds, and puts it in the category the dialog was opened from. */
export function AddingWatch() {
  const pending = useAdding();
  const config = useConfig();
  const { projects } = useWorkspace();
  const dialog = useAddProject();
  const isOpen = dialog?.isOpen === true;
  useEffect(() => {
    if (pending === null || dialog === null) return;
    if (isOpen) {
      // Opened again, from T3's own button. That is another project, and nobody named a category for it.
      if (pending.phase === "closed") setAdding(null);
      else if (pending.phase === "asked") setAdding({ ...pending, phase: "open" });
      return;
    }
    if (pending.phase === "open") setAdding({ ...pending, phase: "closed" });
    if (pending.phase !== "closed") return;
    const ref = addedProject({ known: pending.known, now: refsOf(projects), shown: dialog.shown, hasLanded: dialog.hasLanded });
    const project = ref === null ? undefined : projects.find((entry) => entry.project.members.some((member) => member.ref === ref))?.project;
    if (!project) return;
    setAdding(null);
    const labelOf = (id: string) => config.categories.find((entry) => entry.id === id)?.label;
    const label = labelOf(pending.category);
    const before = config.projects[project.key]?.category ?? "";
    if (project.scratch || label === undefined || before === pending.category) return;
    // T3 also opens a folder that was a project already. Its place was chosen before, and nobody asked to change that.
    if (labelOf(before) !== undefined) {
      toast(`${project.title} was in T3 already, and stays in ${labelOf(before)}. Tick it under Add projects to move it.`);
      return;
    }
    saveProjectNotes(project.key, { category: pending.category });
    toast(`${project.title} is in ${label} now.`);
  });
  useEffect(() => {
    if (pending === null || isOpen) return;
    const timer = setTimeout(() => setAdding(null), PATIENCE);
    return () => clearTimeout(timer);
  }, [pending, isOpen]);
  return null;
}

/** Keeps what was set for a project when Git names its repository, which T3 finds out a while after the project is there. */
export function KeepNotes() {
  const { projects: notes, categories } = useConfig();
  const { projects } = useWorkspace();
  const all = projects.map(({ project }) => project);
  const moved = movedNotes(all, notes, categories.map(({ id }) => id));
  useEffect(() => {
    if (!moved) return;
    updateConfig((config) => ({ ...config, projects: moved.notes }));
    for (const { key, category } of moved.copies) {
      const label = categories.find(({ id }) => id === category)?.label;
      const title = all.find((project) => project.key === key)?.title;
      if (label && title) toast(`${title} is another copy of a project in ${label}, so it is listed there.`);
    }
  });
  return null;
}

function NewProject({ category, close }: { readonly category: string; readonly close: () => void }) {
  const { projects } = useWorkspace();
  const dialog = useAddProject();
  if (dialog === null) return null;
  return (
    <Button
      look="solid"
      icon="plus"
      title="From a folder, a new folder or a Git address"
      onClick={() => {
        close();
        setAdding({ category, known: new Set(refsOf(projects)), phase: "asked" });
        dialog.open();
      }}
    >
      New project
    </Button>
  );
}

function ProjectPicker({ category, label, close }: { readonly category: string; readonly label: string; readonly close: () => void }) {
  const config = useConfig();
  const { projects } = useWorkspace();
  const [query, setQuery] = useState("");
  // Those in the category come first. The order holds while the list is open, or a row would jump away from under the pointer.
  const [first] = useState(() => new Set(inCategory(projects, config, category).map(({ project }) => project.key)));
  const all = projects
    .map(({ project }) => project)
    .filter(({ scratch }) => !scratch)
    .sort((a, b) => Number(first.has(b.key)) - Number(first.has(a.key)) || a.title.localeCompare(b.title));
  const shown = all.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <h2>
        Projects <small>{label}</small>
      </h2>
      {all.length > 8 ? (
        <input
          type="search"
          className="fy-panel-search"
          aria-label="Search projects"
          placeholder={`Search ${all.length} projects`}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      ) : null}
      <ul className="fy-picks">
        {shown.map((project) => {
          const current = config.projects[project.key]?.category ?? "";
          const elsewhere = current === category ? undefined : config.categories.find(({ id }) => id === current)?.label;
          return (
            <li key={project.key}>
              <label>
                <input
                  type="checkbox"
                  checked={current === category}
                  onChange={(event) => saveProjectNotes(project.key, { category: event.currentTarget.checked ? category : "" })}
                />
                <ProjectIcon project={project} size={20} />
                <span>{project.title}</span>
                {/* A project is in one category at a time, so ticking it here takes it out there. */}
                {elsewhere ? <small>in {elsewhere}</small> : null}
              </label>
            </li>
          );
        })}
      </ul>
      {all.length === 0 ? <p className="fy-empty">T3 Code has no projects yet.</p> : null}
      {all.length > 0 && shown.length === 0 ? <p className="fy-empty">No project has this in its name.</p> : null}
      <Boundary name="new project">
        <NewProject category={category} close={close} />
      </Boundary>
    </>
  );
}

/** Opens the list of projects of one category. As an icon beside the fold, or in words where there is none. */
export function AddProjects({ category, label, inWords = false }: { readonly category: string; readonly label: string; readonly inWords?: boolean }) {
  return (
    <Popover
      className="fy-panel"
      align="start"
      // One kind of button for both looks. Another one would take the focus with it when the first project is ticked.
      trigger={(button) => (
        <Button icon="plus" look={inWords ? "pill" : "quiet"} aria-label={`Add projects to ${label}`} title={`Add projects to ${label}`} {...button}>
          {inWords ? "Add projects" : undefined}
        </Button>
      )}
    >
      {(close) => <ProjectPicker category={category} label={label} close={close} />}
    </Popover>
  );
}

const PICTURES = [
  "home", "briefcase", "rocket", "terminal", "globe", "palette",
  "book", "brain", "bot", "idea", "zap", "chart",
  "camera", "image", "users", "chat", "compass", "tag",
  "star", "heart", "folder", "library", "plan", "sun",
] as const;

type Look = Pick<Category, "icon" | "colour">;

function LookFields({ icon = "", colour = "", onChange }: Look & { readonly onChange: (look: Look) => void }) {
  return (
    <>
      <div className="fy-pictures" role="group" aria-label="Icon">
        {PICTURES.map((name) => (
          <button key={name} type="button" aria-label={name} aria-pressed={icon === name} onClick={() => onChange({ icon: icon === name ? "" : name, colour })}>
            <Icon name={name} size={16} />
          </button>
        ))}
      </div>
      <div className="fy-colours" role="group" aria-label="Colour">
        {CATEGORY_COLOURS.map((name) => (
          <button key={name} type="button" aria-label={name} title={name} data-colour={name} aria-pressed={colour === name} onClick={() => onChange({ icon, colour: colour === name ? "" : name })} />
        ))}
      </div>
    </>
  );
}

const isTaken = (categories: ReadonlyArray<Category>, label: string, except = "") =>
  ["all", ...categories.filter(({ id }) => id !== except).map((entry) => entry.label.toLowerCase())].includes(label.toLowerCase());

function CategoryForm({ onAdded }: { readonly onAdded: (id: string) => void }) {
  const { categories } = useConfig();
  const [name, setName] = useState("");
  const [look, setLook] = useState<Look>({ icon: "", colour: "" });
  const label = name.trim();
  const taken = isTaken(categories, label);
  return (
    <form
      className="fy-save"
      onSubmit={(event) => {
        event.preventDefault();
        if (label === "" || taken || categories.length >= MOST_CATEGORIES) return;
        const id = crypto.randomUUID();
        updateConfig((current) => ({ ...current, categories: [...current.categories, { id, label, ...look }] }));
        onAdded(id);
      }}
    >
      <h2>New category</h2>
      <input autoFocus className="fy-panel-search" aria-label="Category name" placeholder="Name, such as Work" maxLength={24} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      {taken ? <p className="fy-faint">There is one with this name already.</p> : null}
      <LookFields {...look} onChange={setLook} />
      <div className="fy-actions">
        <Button type="submit" look="solid" disabled={label === "" || taken}>
          Create
        </Button>
      </div>
    </form>
  );
}

export function AddCategory({ onAdded }: { readonly onAdded: (id: string) => void }) {
  const { categories } = useConfig();
  if (categories.length >= MOST_CATEGORIES) return null;
  return (
    <Popover
      className="fy-panel"
      align="start"
      trigger={(button) => (
        <button type="button" className="fy-category-new" aria-label="New category" title="New category" {...button}>
          <Icon name="plus" size={13} />
        </button>
      )}
    >
      {(close) => (
        <CategoryForm
          onAdded={(id) => {
            close();
            onAdded(id);
          }}
        />
      )}
    </Popover>
  );
}

const changeCategory = (id: string, change: Partial<Category>) =>
  updateConfig((config) => ({ ...config, categories: config.categories.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) }));

/** Puts a category at another place in the row. */
export const placeCategory = (id: string, index: number) =>
  updateConfig((config) => {
    const order = movedTo(config.categories.map((entry) => entry.id), id, index);
    return { ...config, categories: order.map((key) => config.categories.find((entry) => entry.id === key)!) };
  });

function CategorySettings({ category, close, onRemoved }: { readonly category: Category; readonly close: () => void; readonly onRemoved: () => void }) {
  const { categories } = useConfig();
  const [name, setName] = useState(category.label);
  const [isRemoving, setRemoving] = useState(false);
  const { id } = category;
  const at = categories.findIndex((entry) => entry.id === id);
  const label = name.trim();
  const taken = isTaken(categories, label, id);
  const rename = () => {
    if (label !== "" && !taken && label !== category.label) changeCategory(id, { label });
  };
  return (
    <form
      className="fy-save"
      onSubmit={(event) => {
        event.preventDefault();
        rename();
        if (label !== "" && !taken) close();
      }}
    >
      <h2>{category.label}</h2>
      <input className="fy-panel-search" aria-label="Category name" maxLength={24} value={name} onChange={(event) => setName(event.currentTarget.value)} onBlur={(event) => {
          // Escape has closed the panel by now, and it means that the old name stays.
          if (event.currentTarget.closest(":popover-open")) rename();
        }}
      />
      {taken ? <p className="fy-faint">There is one with this name already.</p> : null}
      <LookFields icon={category.icon} colour={category.colour} onChange={(look) => changeCategory(id, look)} />
      <div className="fy-actions">
        <IconButton label="Move left" icon="left" disabled={at <= 0} onClick={() => placeCategory(id, at - 1)} />
        <IconButton label="Move right" icon="right" disabled={at === categories.length - 1} onClick={() => placeCategory(id, at + 1)} />
        {isRemoving ? (
          <Button
            look="solid"
            onClick={({ detail }) => {
              if (detail > 1) return;
              close();
              onRemoved();
              updateConfig((config) => ({ ...config, categories: config.categories.filter((entry) => entry.id !== id) }));
              toast(`${category.label} is gone. Its projects and threads are all still there.`);
            }}
          >
            Remove category
          </Button>
        ) : (
          <Button look="quiet" onClick={() => setRemoving(true)}>
            Remove
          </Button>
        )}
      </div>
    </form>
  );
}

export function EditCategory({ category, onRemoved }: { readonly category: Category; readonly onRemoved: () => void }) {
  return (
    <Popover className="fy-panel" align="start" trigger={(button) => <IconButton label={`Change ${category.label}`} icon="more" {...button} />}>
      {(close) => <CategorySettings category={category} close={close} onRemoved={onRemoved} />}
    </Popover>
  );
}
