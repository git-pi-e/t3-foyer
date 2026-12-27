// Reads the active theme's real colours and publishes readable ones for Foyer's stylesheet.
import { mix, safeTheme, WHITE, type Rgb, type ThemeColors } from "../core/readable";

const STYLE_ID = "foyer-theme-guard";

// Each colour names the T3 variables to try, best first, and what to use when a release drops them.
// The "contrast" ones follow the user's own Contrast setting in T3.
const SOURCES: Record<keyof ThemeColors, string> = {
  background: "var(--background, white)",
  foreground: "var(--contrast-foreground, var(--foreground, #18181b))",
  muted: "var(--contrast-muted-foreground, var(--muted-foreground, #71717a))",
  card: "var(--card, var(--background, white))",
  composer: "var(--app-theme-surface-raised, var(--card, var(--background, white)))",
  composerOnPage:
    "color-mix(in srgb, var(--app-theme-surface-raised, var(--card, white)) var(--glass-opacity, 100%), transparent)",
  popover: "var(--popover, var(--background, white))",
  popoverForeground: "var(--popover-foreground, var(--foreground, #18181b))",
  primary: "var(--primary, #3b82f6)",
  primaryForeground: "var(--primary-foreground, white)",
  good: "var(--success, #10b981)",
  warn: "var(--warning, #f59e0b)",
  bad: "var(--destructive, #ef4444)",
  goodWord: "var(--success-foreground, var(--success, #047857))",
  warnWord: "var(--warning-foreground, var(--warning, #b45309))",
  badWord: "var(--error-foreground, var(--destructive-foreground, #b91c1c))",
  infoWord: "var(--info-foreground, var(--info, #1d4ed8))",
  sidebar: "var(--sidebar, var(--background, white))",
  sidebarForeground: "var(--contrast-sidebar-foreground, var(--sidebar-foreground, #18181b))",
  sidebarMuted: "var(--contrast-sidebar-muted-foreground, var(--sidebar-muted-foreground, #71717a))",
  sidebarHover: "var(--contrast-sidebar-row-hover, var(--sidebar-row-hover, transparent))",
  // The stylesheet mixes these, or takes them from a theme that names its own.
  glow1: "var(--fy-glow-1, transparent)",
  glow2: "var(--fy-glow-2, transparent)",
  glow3: "var(--fy-glow-3, transparent)",
  glow4: "var(--fy-glow-4, transparent)",
  glow5: "var(--fy-glow-5, transparent)",
  ribbon1: "var(--foyer-ribbon-1, var(--primary, #3b82f6))",
  ribbon2: "var(--foyer-ribbon-2, var(--primary, #3b82f6))",
  ribbon3: "var(--foyer-ribbon-3, var(--primary, #3b82f6))",
  toolbarControl: "var(--toolbar-control, var(--background, white))",
  toolbarControlHover: "var(--toolbar-control-hover, var(--toolbar-control, white))",
  toolbarControlForeground: "var(--toolbar-control-foreground, var(--foreground, #18181b))",
};

function readTheme(): ThemeColors | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const probe = document.createElement("span");
  probe.hidden = true;
  document.body.append(probe);
  const read = (source: string, under: Rgb): Rgb => {
    // Important, because a theme's own CSS may recolour every element.
    probe.style.setProperty("color", source, "important");
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = getComputedStyle(probe).color;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 255] = context.getImageData(0, 0, 1, 1).data;
    return mix(under, [red, green, blue], alpha / 255);
  };
  // A theme may use see-through colours, so each one is read on top of what it covers.
  const background = read(SOURCES.background, WHITE);
  const sidebar = read(SOURCES.sidebar, background);
  const entries = Object.entries(SOURCES).map(([name, source]) => [
    name,
    read(source, /^(sidebar.|glow)/.test(name) ? sidebar : background),
  ]);
  probe.remove();
  return Object.fromEntries(entries) as unknown as ThemeColors;
}

function publish() {
  const theme = readTheme();
  if (!theme) return;
  const { colors, shares } = safeTheme(theme, "foyerPictured" in document.documentElement.dataset);
  const css = [
    ":root {",
    ...Object.entries(colors).map(
      ([name, color]) => `--fy-safe-${name}: rgb(${color.map(Math.round).join(" ")});`,
    ),
    ...Object.entries(shares).map(([name, share]) => `--fy-share-${name}: ${share.toFixed(4)};`),
    "}",
  ].join("\n");
  const existing = document.getElementById(STYLE_ID);
  // Writing the same text again would wake the observer that called this, forever.
  if (existing?.textContent === css) return;
  const style = existing ?? document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = css;
  if (!existing) document.head.append(style);
}

/** Follows theme changes until the returned function is called. */
export function startThemeGuard(): () => void {
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(publish);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { attributes: true });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  publish();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.getElementById(STYLE_ID)?.remove();
  };
}
