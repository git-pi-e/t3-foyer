import { useId, useRef, useState, type ReactNode } from "react";

import {
  defaultConfig,
  MOST_CATEGORIES,
  normalizeConfig,
  PRESETS,
  saveConfig,
  saveProjectNotes,
  setFeature,
  updateConfig,
  useConfig,
  type CardId,
  type FoyerConfig,
  type NavItem,
  type NavTarget,
} from "../../core/config";
import { useMetrics, useWorkspace } from "../../core/data";
import { projectNamed } from "../../core/model";
import { FEATURE_GROUPS, whyOff } from "../../core/features";
import { plural } from "../../core/format";
import { homeOf, readSaved } from "../../core/saved";
import { setUi, useUi } from "../../core/ui-state";
import { useThemes } from "../../host/themes";
import { Boundary, useFaults } from "../../kernel/slot";
import { ICONS } from "../../ui/icons";
import { Button, Dialog, Empty, Icon, IconButton, Segmented, Switch, toast } from "../../ui/kit";
import { ProjectIcon } from "../../ui/project-icon";
import { addSaved, useSaved } from "../review/saved-store";
import { placeCategory } from "../sidebar/CategoryEdit";
import { AddWallpaper, chooseWallpaper, WallpaperThumb } from "../wallpaper/Switcher";
import { removeWallpaper, useThemeBackground, useWallpapers } from "../wallpaper/store";

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <div className="fy-setting">
      <div>
        <strong>{label}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
      {children}
    </div>
  );
}

function TextRow({
  label,
  detail,
  value,
  onSave,
  placeholder,
  long = false,
}: {
  readonly label: string;
  readonly detail?: string;
  readonly value: string;
  readonly onSave: (next: string) => void;
  readonly placeholder?: string;
  readonly long?: boolean;
}) {
  const id = useId();
  const field = {
    id,
    defaultValue: value,
    placeholder,
    onBlur: (event: { currentTarget: { value: string } }) => onSave(event.currentTarget.value),
  };
  return (
    <div className="fy-setting fy-setting-stacked">
      <label htmlFor={id}>
        <strong>{label}</strong>
        {detail ? <span>{detail}</span> : null}
      </label>
      {long ? <textarea key={value} rows={4} {...field} /> : <input key={value} {...field} />}
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly unit: string;
  readonly onChange: (next: number) => void;
}) {
  const id = useId();
  return (
    <div className="fy-setting">
      <label htmlFor={id}>
        <strong>{label}</strong>
      </label>
      <span className="fy-slider">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
        />
        <output htmlFor={id}>
          {value}
          {unit}
        </output>
      </span>
    </div>
  );
}

const patch =
  <K extends keyof FoyerConfig>(key: K, change: Partial<FoyerConfig[K]>) =>
  (config: FoyerConfig): FoyerConfig => ({
    ...config,
    [key]: { ...(config[key] as object), ...change },
  });

function FeaturesTab() {
  const { features } = useConfig();
  const matching = PRESETS.find((preset) =>
    Object.entries(preset.features).every(([id, on]) => features[id as keyof typeof features] === on),
  );
  return (
    <>
      <h3>Start from</h3>
      <div className="fy-presets">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={matching?.id === preset.id}
            onClick={() => updateConfig((config) => ({ ...config, features: preset.features }))}
          >
            <strong>{preset.label}</strong>
            <span>{preset.detail}</span>
          </button>
        ))}
      </div>
      {FEATURE_GROUPS.map((group) => (
        <section key={group.label}>
          <h3>{group.label}</h3>
          {group.features.map((feature) => {
            const reason = whyOff(feature, __FOYER_BUILD__.offSlots, __FOYER_BUILD__.offCapabilities);
            return (
              <Row
                key={feature.id}
                label={feature.label}
                detail={reason ?? feature.detail}
              >
                <Switch
                  label={feature.label}
                  checked={features[feature.id] && reason === null}
                  disabled={reason !== null}
                  onChange={(on) => setFeature(feature.id, on)}
                />
              </Row>
            );
          })}
        </section>
      ))}
    </>
  );
}

const CARD_LABELS: Record<CardId, string> = {
  inbox: "Inbox",
  resume: "Pick up where you left off",
  bars: "Activity bars",
  trends: "Trend lines",
  loops: "Scheduled tasks",
  notes: "Notes",
};

/** Moves a card one step. Sideways moves put it at the end of the next column. */
export function moveCard(
  columns: ReadonlyArray<ReadonlyArray<CardId>>,
  id: CardId,
  direction: "up" | "down" | "left" | "right",
): ReadonlyArray<ReadonlyArray<CardId>> {
  const column = columns.findIndex((cards) => cards.includes(id));
  const next = columns.map((cards) => [...cards]);
  const from = next[column];
  if (!from) return columns;
  const row = from.indexOf(id);
  if (direction === "up" || direction === "down") {
    const target = row + (direction === "up" ? -1 : 1);
    if (target < 0 || target >= from.length) return columns;
    [from[row], from[target]] = [from[target]!, from[row]!];
    return next;
  }
  const to = next[column + (direction === "left" ? -1 : 1)];
  if (!to) return columns;
  from.splice(row, 1);
  to.push(id);
  return next;
}

function HomeTab() {
  const config = useConfig();
  const { home } = config;
  const move = (id: CardId, direction: "up" | "down" | "left" | "right") =>
    updateConfig(patch("home", { columns: moveCard(home.columns, id, direction) }));
  return (
    <>
      <TextRow
        label="Your name"
        detail="Used in the greeting"
        value={config.name}
        onSave={(name) => updateConfig((current) => ({ ...current, name: name.trim() }))}
      />
      <TextRow
        label="Line under the greeting"
        value={config.subtitle}
        onSave={(subtitle) => updateConfig((current) => ({ ...current, subtitle: subtitle.trim() }))}
      />
      <h3>Card layout</h3>
      <div className="fy-layout">
        {home.columns.map((cards, column) => (
          <div key={column}>
            {cards.map((id, row) => (
              <div key={id} className="fy-layout-card">
                <span>{CARD_LABELS[id]}</span>
                <span>
                  <IconButton label={`Move ${CARD_LABELS[id]} left`} icon="left" disabled={column === 0} onClick={() => move(id, "left")} />
                  <IconButton label={`Move ${CARD_LABELS[id]} up`} icon="up" disabled={row === 0} onClick={() => move(id, "up")} />
                  <IconButton label={`Move ${CARD_LABELS[id]} down`} icon="down" disabled={row === cards.length - 1} onClick={() => move(id, "down")} />
                  <IconButton label={`Move ${CARD_LABELS[id]} right`} icon="right" disabled={column === home.columns.length - 1} onClick={() => move(id, "right")} />
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <h3>Amounts</h3>
      <SliderRow label="Days to look back" value={home.days} min={1} max={60} unit=" d" onChange={(days) => updateConfig(patch("home", { days }))} />
      <SliderRow label="Inbox rows" value={home.inboxLimit} min={1} max={20} unit="" onChange={(inboxLimit) => updateConfig(patch("home", { inboxLimit }))} />
      <SliderRow label="Rows to pick up" value={home.resumeLimit} min={1} max={20} unit="" onChange={(resumeLimit) => updateConfig(patch("home", { resumeLimit }))} />
    </>
  );
}

// Foyer's own themes, each with the wallpaper it was drawn for.
const LOOKS: ReadonlyArray<{ readonly id: string; readonly wallpaper: string; readonly detail: string }> = [
  { id: "foyer", wallpaper: "harbor", detail: "Pastel dawn, or a deep evening in dark mode" },
  { id: "foyer-coast", wallpaper: "coast", detail: "Sea glass and sand" },
  { id: "foyer-valley", wallpaper: "valley", detail: "Moss, straw and late sun" },
  { id: "foyer-orbit", wallpaper: "orbit", detail: "Ice blue, or near black in dark mode" },
];

/** Sets T3's theme and Foyer's wallpaper together. */
function Looks() {
  const themes = useThemes();
  const { wallpaper } = useConfig();
  const looks = LOOKS.flatMap((look) => {
    const theme = themes.published.find(({ id }) => id === look.id);
    return theme ? [{ ...look, label: theme.label }] : [];
  });
  if (looks.length === 0) {
    return (
      <Empty>
        Foyer’s themes are not installed. Run <code>foyer themes install</code>.
      </Empty>
    );
  }
  return (
    <div className="fy-presets">
      {looks.map(({ id, label, detail, wallpaper: matching }) => (
        <button
          key={id}
          type="button"
          aria-pressed={themes.active === id && wallpaper.active === matching}
          onClick={() => {
            if (themes.choose(id)) chooseWallpaper(matching);
            else toast("T3 Code could not switch the theme.");
          }}
        >
          <strong>{label}</strong>
          <span>{detail}</span>
        </button>
      ))}
    </div>
  );
}

function LookTab() {
  const { wallpaper, glass } = useConfig();
  const wallpapers = useWallpapers();
  const themed = useThemeBackground();
  const offered = wallpapers.filter(({ kind }) => kind !== "theme" || themed);
  return (
    <>
      <h3>Foyer’s looks</h3>
      <Boundary name="looks">
        <Looks />
      </Boundary>
      <h3>Wallpaper</h3>
      <Row
        label="Automatic"
        detail="Uses your theme’s own picture. Themes without one get Harbor"
      >
        <Switch
          label="Automatic wallpaper"
          checked={wallpaper.active === "auto"}
          onChange={(on) => chooseWallpaper(on ? "auto" : "none")}
        />
      </Row>
      <div className="fy-wall-grid">
        {offered.map((entry) => {
          const listed = wallpaper.order.includes(entry.id);
          return (
            <div key={entry.id}>
              <button type="button" aria-pressed={wallpaper.active === entry.id} onClick={() => chooseWallpaper(entry.id)}>
                <WallpaperThumb wallpaper={entry} />
                <span>{entry.name}</span>
              </button>
              <IconButton
                label={listed ? `Remove ${entry.name} from the header` : `Show ${entry.name} in the header`}
                icon="star"
                aria-pressed={listed}
                onClick={() =>
                  updateConfig(
                    patch("wallpaper", {
                      order: listed
                        ? wallpaper.order.filter((id) => id !== entry.id)
                        : [...wallpaper.order, entry.id],
                    }),
                  )
                }
              />
              {entry.custom ? (
                <IconButton
                  label={`Delete ${entry.name}`}
                  icon="trash"
                  onClick={() => {
                    void removeWallpaper(entry.id).then(
                      () =>
                        updateConfig(
                          patch("wallpaper", {
                            order: wallpaper.order.filter((id) => id !== entry.id),
                            ...(wallpaper.active === entry.id ? { active: "none" } : {}),
                          }),
                        ),
                      () => toast("The image could not be deleted."),
                    );
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <AddWallpaper>Add an image</AddWallpaper>
      <Row label="Show it on">
        <Segmented
          label="Where the wallpaper shows"
          value={wallpaper.show}
          onChange={(show) => updateConfig(patch("wallpaper", { show }))}
          options={[
            { value: "home", label: "Home" },
            { value: "pages", label: "Home and pages" },
            { value: "everywhere", label: "Chats too" },
          ]}
        />
      </Row>
      <SliderRow label="Dim" value={wallpaper.dim} min={0} max={90} unit="%" onChange={(dim) => updateConfig(patch("wallpaper", { dim }))} />
      <SliderRow label="Blur" value={wallpaper.blur} min={0} max={40} unit=" px" onChange={(blur) => updateConfig(patch("wallpaper", { blur }))} />
      <h3>Glass</h3>
      <Row label="Tone" detail="Automatic picks light or dark glass from the wallpaper">
        <Segmented
          label="Glass tone"
          value={glass.tone}
          onChange={(tone) => updateConfig(patch("glass", { tone }))}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "theme", label: "Theme" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </Row>
      <SliderRow label="Opacity" value={glass.opacity} min={10} max={100} unit="%" onChange={(opacity) => updateConfig(patch("glass", { opacity }))} />
      <SliderRow label="Glass blur" value={glass.blur} min={0} max={60} unit=" px" onChange={(blur) => updateConfig(patch("glass", { blur }))} />
      <SliderRow label="Corners" value={glass.radius} min={0} max={32} unit=" px" onChange={(radius) => updateConfig(patch("glass", { radius }))} />
    </>
  );
}

const TARGETS: ReadonlyArray<{ readonly value: NavTarget; readonly label: string }> = [
  { value: "home", label: "Home" },
  { value: "loops", label: "Open Loops" },
  { value: "vault", label: "Library folder" },
  { value: "fleet", label: "Fleet" },
  { value: "project", label: "Project" },
  { value: "link", label: "Web address" },
  { value: "schedules", label: "Scheduled tasks" },
  { value: "usage", label: "Usage" },
  { value: "pullRequests", label: "Pull requests" },
  { value: "issues", label: "Issues" },
  { value: "workflows", label: "Workflows" },
  { value: "settings", label: "T3 settings" },
];

function NavEditor() {
  const { nav } = useConfig();
  const { projects } = useWorkspace();
  const save = (next: ReadonlyArray<NavItem>) => updateConfig((config) => ({ ...config, nav: next }));
  const edit = (index: number, change: Partial<NavItem>) =>
    save(nav.map((item, at) => (at === index ? { ...item, ...change } : item)));
  const swap = (index: number, other: number) => {
    const next = [...nav];
    [next[index], next[other]] = [next[other]!, next[index]!];
    save(next);
  };
  return (
    <>
      {nav.map((item, index) => (
        <div key={item.id} className="fy-nav-edit">
          <select aria-label={`Icon for ${item.label}`} value={item.icon} onChange={(event) => edit(index, { icon: event.currentTarget.value })}>
            {Object.keys(ICONS).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <Icon name={item.icon} />
          <input aria-label="Label" key={item.label} defaultValue={item.label} onBlur={(event) => edit(index, { label: event.currentTarget.value.trim() || item.label })} />
          <select aria-label={`What ${item.label} opens`} value={item.target} onChange={(event) => edit(index, { target: event.currentTarget.value as NavTarget, value: "" })}>
            {TARGETS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {item.target === "project" ? (
            <select aria-label="Project" value={projectNamed(projects, item.value)?.project.key ?? item.value} onChange={(event) => edit(index, { value: event.currentTarget.value })}>
              <option value="">Choose…</option>
              {projects.map(({ project }) => (
                <option key={project.key} value={project.key}>
                  {project.title}
                </option>
              ))}
            </select>
          ) : item.target === "link" || item.target === "vault" ? (
            <input aria-label={item.target === "link" ? "Address" : "Folder"} key={item.value} defaultValue={item.value} placeholder={item.target === "link" ? "https://" : "60-sources"} onBlur={(event) => edit(index, { value: event.currentTarget.value.trim() })} />
          ) : (
            <span />
          )}
          <label>
            <input type="checkbox" checked={item.more} onChange={(event) => edit(index, { more: event.currentTarget.checked })} /> In More
          </label>
          <span>
            <IconButton label={`Move ${item.label} up`} icon="up" disabled={index === 0} onClick={() => swap(index, index - 1)} />
            <IconButton label={`Move ${item.label} down`} icon="down" disabled={index === nav.length - 1} onClick={() => swap(index, index + 1)} />
            <IconButton label={`Remove ${item.label}`} icon="trash" onClick={() => save(nav.filter((_, at) => at !== index))} />
          </span>
        </div>
      ))}
      <Button
        icon="plus"
        onClick={() =>
          save([
            ...nav,
            { id: crypto.randomUUID(), label: "New item", icon: "star", target: "project", value: "", more: false },
          ])
        }
      >
        Add an item
      </Button>
    </>
  );
}

function ProjectsTab() {
  const config = useConfig();
  const { projects } = useWorkspace();
  const { categories } = config;
  const saveCategories = (next: FoyerConfig["categories"]) =>
    updateConfig((current) => ({ ...current, categories: next }));
  return (
    <>
      <h3>Categories</h3>
      {categories.map((category, index) => (
        <div key={category.id} className="fy-category-edit">
          <input
            aria-label="Category name"
            key={category.label}
            defaultValue={category.label}
            onBlur={(event) => {
              const label = event.currentTarget.value.trim() || category.label;
              saveCategories(categories.map((entry, at) => (at === index ? { ...entry, label } : entry)));
            }}
          />
          <IconButton label={`Move ${category.label} up`} icon="up" disabled={index === 0} onClick={() => placeCategory(category.id, index - 1)} />
          <IconButton label={`Move ${category.label} down`} icon="down" disabled={index === categories.length - 1} onClick={() => placeCategory(category.id, index + 1)} />
          <IconButton label={`Remove ${category.label}`} icon="trash" onClick={() => saveCategories(categories.filter(({ id }) => id !== category.id))} />
        </div>
      ))}
      <Button icon="plus" disabled={categories.length >= MOST_CATEGORIES} onClick={() => saveCategories([...categories, { id: crypto.randomUUID(), label: "New" }])}>
        Add a category
      </Button>
      <h3>Projects</h3>
      {projects
        .filter(({ project }) => !project.scratch)
        .map(({ project }) => (
          <div key={project.key} className="fy-setting">
            <span className="fy-project-name">
              <ProjectIcon project={project} size={20} />
              {project.title}
            </span>
            <select aria-label={`Category for ${project.title}`} value={config.projects[project.key]?.category ?? ""} onChange={(event) => saveProjectNotes(project.key, { category: event.currentTarget.value })}>
              <option value="">None</option>
              {categories.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        ))}
      {projects.length === 0 ? <Empty>Projects you add to T3 Code show up here.</Empty> : null}
    </>
  );
}

function VaultTab() {
  const { vault } = useConfig();
  const { projects } = useWorkspace();
  const save = (change: Partial<FoyerConfig["vault"]>) => updateConfig(patch("vault", change));
  return (
    <>
      <TextRow label="Notes folder" detail="On this machine, such as ~/vault. Saving new notes also needs the folder to be a T3 Code project" value={vault.path} placeholder="~/vault" onSave={(path) => save({ path: path.trim().replace(/(.)\/+$/, "$1") })} />
      <TextRow label="Folder for new notes" value={vault.inboxFolder} onSave={(inboxFolder) => save({ inboxFolder: inboxFolder.trim() })} />
      <TextRow label="Folder with one folder per project" detail="Foyer reads the next step from status.md in each one. Gallery Guide’s folder is gallery-guide" value={vault.projectsFolder} onSave={(projectsFolder) => save({ projectsFolder: projectsFolder.trim() })} />
      <Row label="Ask in this project" detail="Where Ask my brain starts its threads">
        <select aria-label="Ask in this project" value={projectNamed(projects, vault.askProject)?.project.key ?? vault.askProject} onChange={(event) => save({ askProject: event.currentTarget.value })}>
          <option value="">Automatic</option>
          {projects.map(({ project }) => (
            <option key={project.key} value={project.key}>
              {project.title}
            </option>
          ))}
        </select>
      </Row>
      <TextRow long label="Ask prompt" detail="{vault} is the folder and {question} is what you typed" value={vault.askPrompt} onSave={(askPrompt) => save({ askPrompt })} />
    </>
  );
}

const METRICS_EXAMPLE = `{
  "bars": {
    "title": "What’s working",
    "subtitle": "Site visitors · 7 days",
    "items": [{ "label": "example.com", "value": 352, "url": "https://example.com" }]
  },
  "trends": {
    "title": "Growth",
    "items": [{ "label": "X", "sub": "@you", "value": 16301, "delta": "131 new", "points": [1, 3, 2] }]
  },
  "insights": ["example.com had its best week"]
}`;

function DataTab() {
  const config = useConfig();
  const { metrics, error } = useMetrics();
  return (
    <>
      <TextRow
        label="Metrics file"
        detail="A JSON file on this machine that fills the bars and trends cards. Leave it empty to use T3 Code’s own activity"
        value={config.data.metricsFile}
        placeholder="~/.t3/foyer-metrics.json"
        onSave={(metricsFile) => updateConfig(patch("data", { metricsFile: metricsFile.trim() }))}
      />
      {error ? <p className="fy-problem">{error}</p> : metrics ? <p className="fy-good">The file was read.</p> : null}
      <details>
        <summary>What the file looks like</summary>
        <pre className="foyer-plain">{METRICS_EXAMPLE}</pre>
      </details>
      <h3>Prompts</h3>
      <SliderRow label="Swarm size" value={config.swarm.count} min={2} max={16} unit="" onChange={(count) => updateConfig(patch("swarm", { count }))} />
      <TextRow long label="Swarm prompt" detail="{count} is the size and {prompt} is your message" value={config.swarm.prompt} onSave={(prompt) => updateConfig(patch("swarm", { prompt }))} />
      <TextRow long label="New brief" value={config.prompts.brief} onSave={(brief) => updateConfig(patch("prompts", { brief }))} />
      <TextRow long label="Draft a plan" detail="{step} is the project’s next step" value={config.prompts.plan} onSave={(plan) => updateConfig(patch("prompts", { plan }))} />
    </>
  );
}

/** Saved decisions whose project T3 does not list, such as a folder that was removed and added again. Nothing else shows them. */
function LostDecisions() {
  const { projects, threads } = useWorkspace();
  const all = projects.map(({ project }) => project);
  const lost = useSaved().filter((entry) => {
    const thread = threads.find(({ environmentId, id }) => environmentId === entry.environmentId && id === entry.threadId);
    return homeOf(entry, thread?.projectRef, all) === null;
  });
  // While T3 is still loading its projects, every decision would look lost.
  if (lost.length === 0 || all.length === 0) return null;
  return (
    <details className="fy-guides fy-lost">
      <summary>
        Without a project in T3 <small>{lost.length}</small>
      </summary>
      <ul>
        {lost.map((entry) => (
          <li key={entry.key}>
            <span className="fy-row-text">
              <strong>{entry.text}</strong>
              <span>
                {entry.projectTitle ?? "Unknown project"} · {entry.thread}
              </span>
            </span>
            <select
              aria-label="Move to a project"
              value=""
              onChange={(event) => {
                const home = all.find(({ key }) => key === event.currentTarget.value);
                if (home) addSaved([{ ...entry, projectRef: home.members[0]!.ref, project: home.key, projectTitle: home.title }]);
              }}
            >
              <option value="">Move to…</option>
              {all.map(({ key, title }) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Whether a file holds Foyer's settings. Anything else would read as "all defaults" and wipe what is here. */
const holdsSettings = (value: unknown) =>
  typeof value === "object" && value !== null && !Array.isArray(value) && ["features", "home", "nav", "wallpaper", "glass"].some((part) => part in value);

function BackupTab() {
  const config = useConfig();
  const input = useRef<HTMLInputElement>(null);
  const decisions = useRef<HTMLInputElement>(null);
  const saved = useSaved();
  const [confirming, setConfirming] = useState(false);
  const download = (value: unknown, name: string) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Row label="Save settings to a file" detail="Everything except your own wallpaper images and saved decisions">
        <Button icon="download" onClick={() => download(config, "foyer.config.json")}>
          Export
        </Button>
      </Row>
      <Row label="Load settings from a file" detail="Replaces the settings on this device">
        <Button icon="upload" onClick={() => input.current?.click()}>
          Import
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void file?.text().then((source) => {
              try {
                const value: unknown = JSON.parse(source);
                if (!holdsSettings(value)) {
                  toast("That file has no Foyer settings in it, so nothing changed.");
                  return;
                }
                saveConfig(normalizeConfig(value, defaultConfig()));
                toast("Settings loaded.");
              } catch {
                toast("That file is not valid JSON, so nothing changed.");
              }
            });
          }}
        />
      </Row>
      <Row
        label="Decisions you saved from messages"
        detail={`${saved.length} on this device. Export keeps a copy, and Import adds to what is here`}
      >
        <span className="fy-actions">
          <Button icon="download" disabled={saved.length === 0} onClick={() => download(saved, "foyer.decisions.json")}>
            Export
          </Button>
          <Button icon="upload" onClick={() => decisions.current?.click()}>
            Import
          </Button>
        </span>
        <input
          ref={decisions}
          type="file"
          accept="application/json"
          hidden
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void file?.text().then((source) => {
              const found = readSaved(source)?.entries ?? [];
              if (found.length === 0) toast("That file has no saved decisions in it, so nothing changed.");
              else if (addSaved(found)) toast(`Read ${plural(found.length, "decision")}.`);
            });
          }}
        />
      </Row>
      <Boundary name="decisions without a project">
        <LostDecisions />
      </Boundary>
      <Row label="Reset" detail="Goes back to the defaults. Your images and decisions stay">
        {confirming ? (
          <span className="fy-actions">
            <Button
              look="solid"
              onClick={() => {
                saveConfig(defaultConfig());
                setConfirming(false);
              }}
            >
              Reset everything
            </Button>
            <Button look="quiet" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </span>
        ) : (
          <Button onClick={() => setConfirming(true)}>Reset</Button>
        )}
      </Row>
    </>
  );
}

function HealthTab() {
  const faults = useFaults();
  const { t3, foyer, builtAt, offSlots, offCapabilities } = __FOYER_BUILD__;
  const off = [...offSlots, ...offCapabilities];
  return (
    <>
      <Row label="Foyer" detail={`Built ${new Date(builtAt).toLocaleString()}`}>
        <span>{foyer}</span>
      </Row>
      <Row label="Made for T3 Code">
        <span>{t3}</span>
      </Row>
      <h3>Connections to T3 Code</h3>
      {off.length === 0 ? (
        <p className="fy-good">Every connection fits this version.</p>
      ) : (
        off.map(({ id, label, reason }) => <Row key={id} label={`${label} is off`} detail={reason} children={null} />)
      )}
      <h3>Problems since the app opened</h3>
      {faults.length === 0 ? (
        <p className="fy-good">None.</p>
      ) : (
        faults.map(({ slot, message, at }) => <Row key={`${slot}${at}`} label={slot} detail={message} children={null} />)
      )}
      <h3>If something looks wrong</h3>
      <p>
        Choose View, then Restore Bundled Frontend, to go back to stock T3 Code. To undo the last Foyer
        build, run <code>foyer rollback</code>.
      </p>
    </>
  );
}

const TABS = [
  { id: "features", label: "Features", icon: "customize", Content: FeaturesTab },
  { id: "home", label: "Home", icon: "home", Content: HomeTab },
  { id: "look", label: "Look", icon: "image", Content: LookTab },
  { id: "nav", label: "Sidebar items", icon: "checklist", Content: NavEditor },
  { id: "projects", label: "Projects", icon: "folder", Content: ProjectsTab },
  { id: "vault", label: "Notes", icon: "book", Content: VaultTab },
  { id: "data", label: "Data and prompts", icon: "chart", Content: DataTab },
  { id: "backup", label: "Backup", icon: "download", Content: BackupTab },
  { id: "health", label: "Health", icon: "heart", Content: HealthTab },
] as const;

export function SettingsDialog() {
  const { settings } = useUi();
  if (settings === null) return null;
  const active = TABS.find(({ id }) => id === settings) ?? TABS[0];
  const { Content } = active;
  return (
    <Dialog title="Customize Foyer" wide onClose={() => setUi({ settings: null })}>
      <div className="fy-settings">
        <div role="tablist" aria-label="Settings" aria-orientation="vertical">
          {TABS.map(({ id, label, icon }) => (
            <button key={id} type="button" role="tab" aria-selected={id === active.id} onClick={() => setUi({ settings: id })}>
              <Icon name={icon} size={15} />
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" aria-label={active.label} className="fy-settings-panel" key={active.id}>
          <Boundary
            name={`settings: ${active.label}`}
            fallback={<Empty>This tab stopped working. The Health tab says why.</Empty>}
          >
            <Content />
          </Boundary>
        </div>
      </div>
    </Dialog>
  );
}
