// Foyer's own themes, as T3 Code theme files.
// They are ordinary T3 themes, so they also work with the stock frontend.
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";

/** Every file that Foyer writes starts its CSS with this, so it never replaces anyone else's theme. */
const MARK = "/* Made by Foyer. */";

/**
 * One appearance of a theme.
 * `glow` is the five sidebar patches from top to bottom, and `ribbon` colours bars and the current item.
 */
const PALETTES = {
  foyer: {
    name: "Foyer",
    light: {
      canvas: "#fbfaff",
      surface: "#ffffff",
      overlay: "#ffffff",
      text: "#1f2138",
      muted: "#5b5e78",
      border: "#e2def0",
      input: "#cfcae4",
      accent: "#3f5fe0",
      onAccent: "#ffffff",
      quiet: "#f0edfa",
      sidebar: "#f3edf9",
      sideText: "#20223a",
      sideMuted: "#50536c",
      sideRow: "#fbf9fe",
      message: "#ece8fb",
      glow: ["#c2e7f9", "#d9cdfa", "#f9cfe4", "#fae3d6", "#cbf1e7"],
      ribbon: ["#74c3f7", "#ae98f3", "#f296c8"],
    },
    dark: {
      canvas: "#11121d",
      surface: "#181a29",
      overlay: "#1f2235",
      text: "#ececfa",
      muted: "#a7aac9",
      border: "#2b2e47",
      input: "#3a3e5e",
      accent: "#a5b8ff",
      onAccent: "#10121f",
      quiet: "#23263b",
      sidebar: "#151728",
      sideText: "#ececfa",
      sideMuted: "#b4b7d4",
      sideRow: "#23263c",
      message: "#272a45",
      glow: ["#17405c", "#372a68", "#522547", "#47302a", "#14443d"],
      ribbon: ["#7cc8f8", "#b9a5f6", "#f3a0cd"],
    },
  },
  "foyer-coast": {
    name: "Foyer Coast",
    light: {
      canvas: "#f6fbfc",
      surface: "#ffffff",
      overlay: "#ffffff",
      text: "#12303a",
      muted: "#4a6670",
      border: "#d5e6ea",
      input: "#bcd5dc",
      accent: "#0b6b86",
      onAccent: "#ffffff",
      quiet: "#e8f4f6",
      sidebar: "#e8f4f6",
      sideText: "#12303a",
      sideMuted: "#41606b",
      sideRow: "#f7fcfd",
      message: "#dcf0f4",
      glow: ["#bce4f5", "#c8dcf9", "#cfeee3", "#f7edd3", "#b9e9e5"],
      ribbon: ["#3fb4e0", "#4ccbb8", "#e8c66a"],
    },
    dark: {
      canvas: "#0a1720",
      surface: "#0f1f2a",
      overlay: "#152a37",
      text: "#e4f2f7",
      muted: "#9dbac6",
      border: "#1d3644",
      input: "#2a4a5a",
      accent: "#7fd0ee",
      onAccent: "#06202b",
      quiet: "#17303e",
      sidebar: "#0c1b25",
      sideText: "#e4f2f7",
      sideMuted: "#abc5d0",
      sideRow: "#173140",
      message: "#17384a",
      glow: ["#114a66", "#1b3566", "#124d44", "#403720", "#0c5150"],
      ribbon: ["#6fcbf0", "#6fdcc8", "#f0d287"],
    },
  },
  "foyer-valley": {
    name: "Foyer Valley",
    light: {
      canvas: "#fbfaf4",
      surface: "#fffefa",
      overlay: "#fffefa",
      text: "#272a1f",
      muted: "#5c604d",
      border: "#e2e0d0",
      input: "#cfccb6",
      accent: "#466f26",
      onAccent: "#ffffff",
      quiet: "#efeee0",
      sidebar: "#f0efe2",
      sideText: "#272a1f",
      sideMuted: "#525644",
      sideRow: "#faf9f1",
      message: "#e8ebd6",
      glow: ["#d9e9c2", "#f5e4b5", "#f4d6ba", "#e9e4ca", "#cbe4cf"],
      ribbon: ["#8fbf5a", "#e0b84c", "#e08f5a"],
    },
    dark: {
      canvas: "#10130d",
      surface: "#171b13",
      overlay: "#1f241a",
      text: "#eef0e2",
      muted: "#afb59b",
      border: "#2a3022",
      input: "#3b4430",
      accent: "#bfdc7d",
      onAccent: "#1a2110",
      quiet: "#242a1d",
      sidebar: "#13170f",
      sideText: "#eef0e2",
      sideMuted: "#bac0a6",
      sideRow: "#252c1d",
      message: "#2b3420",
      glow: ["#2d441b", "#4a3e16", "#4b2c1b", "#38341d", "#1b3f2e"],
      ribbon: ["#a8d46f", "#ecc96a", "#eda276"],
    },
  },
  "foyer-orbit": {
    name: "Foyer Orbit",
    light: {
      canvas: "#f7f9fd",
      surface: "#ffffff",
      overlay: "#ffffff",
      text: "#151b2b",
      muted: "#525c74",
      border: "#dbe2ef",
      input: "#c3cee2",
      accent: "#2a5bd7",
      onAccent: "#ffffff",
      quiet: "#e9eef8",
      sidebar: "#e9eef8",
      sideText: "#151b2b",
      sideMuted: "#49546d",
      sideRow: "#f8fafe",
      message: "#dfe8fb",
      glow: ["#c2dbfc", "#d2d3fa", "#dde5f2", "#f7e7da", "#c4ebf6"],
      ribbon: ["#5b95f5", "#8d86f0", "#f0a878"],
    },
    dark: {
      canvas: "#05070d",
      surface: "#0b0f19",
      overlay: "#121827",
      text: "#e8eefc",
      muted: "#9ba8c4",
      border: "#1a2236",
      input: "#29344f",
      accent: "#8fb6ff",
      onAccent: "#061027",
      quiet: "#151c2d",
      sidebar: "#070a13",
      sideText: "#e8eefc",
      sideMuted: "#aab6d0",
      sideRow: "#141c30",
      message: "#152244",
      glow: ["#0f2f68", "#211e57", "#141c2f", "#40271a", "#0c3f50"],
      ribbon: ["#76a9ff", "#a49bf8", "#f5b58b"],
    },
  },
};

const STATUS = {
  light: {
    error: "#c42f45",
    errorForeground: "#a3233a",
    errorSurface: "#fdeaee",
    warning: "#b26a00",
    warningForeground: "#8a5200",
    warningSurface: "#fdf3e0",
    searchMatchBackground: "#ffe08f",
    searchMatchForeground: "#21180a",
    searchMatchActiveBackground: "#eea52b",
    searchMatchActiveForeground: "#21180a",
  },
  dark: {
    error: "#ff8296",
    errorForeground: "#ffa3b1",
    errorSurface: "#3b1a24",
    warning: "#f3b95f",
    warningForeground: "#f7cb86",
    warningSurface: "#38290f",
    searchMatchBackground: "#7a601f",
    searchMatchForeground: "#fbf6ea",
    searchMatchActiveBackground: "#eea52b",
    searchMatchActiveForeground: "#21180a",
  },
};

/** Spells out every colour role, because T3 fills a missing one from a different palette. */
const roles = (palette, appearance) => ({
  canvas: palette.canvas,
  chrome: palette.canvas,
  toolbar: palette.canvas,
  toolbarForeground: palette.text,
  toolbarBorder: palette.border,
  toolbarControl: palette.surface,
  toolbarControlForeground: palette.text,
  toolbarControlHover: palette.quiet,
  surface: palette.surface,
  surfaceRaised: palette.surface,
  surfaceOverlay: palette.overlay,
  text: palette.text,
  textMuted: palette.muted,
  border: palette.border,
  input: palette.input,
  focus: palette.accent,
  accent: palette.accent,
  accentForeground: palette.onAccent,
  secondary: palette.quiet,
  secondaryForeground: palette.text,
  muted: palette.quiet,
  mutedForeground: palette.muted,
  placeholder: palette.muted,
  secondaryLabel: palette.muted,
  iconMuted: palette.muted,
  ...STATUS[appearance],
  update: palette.accent,
  updateForeground: palette.accent,
  updateSurface: palette.quiet,
  accentSurface: palette.quiet,
  accentSurfaceForeground: palette.text,
  messageSurface: palette.message,
  messageForeground: palette.text,
  messageAction: palette.accent,
  messageActionForeground: palette.onAccent,
  messageActionHover: palette.accent,
  codeBackground: palette.quiet,
  codeForeground: palette.text,
  sidebar: palette.sidebar,
  sidebarForeground: palette.sideText,
  sidebarMutedForeground: palette.sideMuted,
  sidebarControlSurface: palette.sideRow,
  sidebarRowHover: palette.sideRow,
  sidebarRowActive: palette.sideRow,
  sidebarRowSelected: palette.sideRow,
  sidebarBorder: palette.border,
  terminalBackground: palette.canvas,
  terminalForeground: palette.text,
  terminalCursor: palette.accent,
  terminalSelection: palette.message,
  terminalScrollbar: palette.border,
  terminalScrollbarHover: palette.input,
});

const variables = ({ glow, ribbon }) =>
  [
    ...glow.map((color, index) => `  --foyer-glow-${index + 1}: ${color};`),
    ...ribbon.map((color, index) => `  --foyer-ribbon-${index + 1}: ${color};`),
  ].join("\n");

const css = ({ light, dark }) => `${MARK}
:root:not(.dark) {
${variables(light)}
}
.dark {
${variables(dark)}
}
/* Foyer paints the glow itself, with a switch. This is the same glow for the stock frontend. */
:root:not([data-foyer-tone]) [data-slot="sidebar-inner"] {
  background-image:
    radial-gradient(130% 36% at 0% 0%, var(--foyer-glow-1), transparent),
    radial-gradient(120% 40% at 100% 18%, var(--foyer-glow-2), transparent),
    radial-gradient(140% 34% at 10% 50%, var(--foyer-glow-3), transparent),
    radial-gradient(130% 30% at 90% 76%, var(--foyer-glow-4), transparent),
    radial-gradient(140% 30% at 40% 104%, var(--foyer-glow-5), transparent) !important;
  background-size: auto !important;
  background-repeat: no-repeat !important;
}
`;

export const THEMES = Object.entries(PALETTES).map(([id, { name, light, dark }]) => ({
  id,
  palettes: { light, dark },
  file: {
    version: 1,
    name,
    appearance: "light",
    canvas: light.canvas,
    accent: light.accent,
    colors: roles(light, "light"),
    variants: { dark: roles(dark, "dark") },
    css: css({ light, dark }),
  },
}));

export const themesFolder = () =>
  Path.join(process.env.T3CODE_HOME ?? Path.join(OS.homedir(), ".t3"), "userdata/themes");

const isOurs = (file) => {
  try {
    return String(JSON.parse(FS.readFileSync(file, "utf8")).css ?? "").startsWith(MARK);
  } catch {
    return false;
  }
};

/** Publishes the themes for T3 to list. It never changes which theme is in use. */
export function installThemes(folder = themesFolder()) {
  FS.mkdirSync(folder, { recursive: true });
  return THEMES.map(({ id, file }) => {
    const target = Path.join(folder, `${id}.json`);
    if (FS.existsSync(target) && !isOurs(target)) return { id, name: file.name, installed: false };
    // T3 watches the folder, so each file arrives whole.
    const draft = Path.join(folder, `.${id}.${process.pid}.tmp`);
    FS.writeFileSync(draft, `${JSON.stringify(file, null, 2)}\n`);
    FS.renameSync(draft, target);
    return { id, name: file.name, installed: true };
  });
}

export function removeThemes(folder = themesFolder()) {
  return THEMES.filter(({ id }) => {
    const target = Path.join(folder, `${id}.json`);
    if (!FS.existsSync(target) || !isOurs(target)) return false;
    FS.rmSync(target);
    return true;
  }).map(({ file }) => file.name);
}
