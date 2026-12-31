// Gives the canvas the active T3 theme, as variables that canvas.css reads.
import { BLACK, contrast, luminance, mix, readable, WHITE, type Rgb } from "../../core/readable";
import { withColors } from "../../ui/read-colors";
import { onThemeChange } from "../../ui/theme-watch";

// The "contrast" ones follow the user's own Contrast setting in T3.
const SOURCES = {
  page: "var(--background, white)",
  text: "var(--contrast-foreground, var(--foreground, #18181b))",
  card: "var(--card, var(--background, white))",
  hot: "var(--primary, #3b82f6)",
  onHot: "var(--primary-foreground, white)",
  // The same ones that T3's sidebar writes a thread's state in.
  work: "var(--info-foreground, var(--info, #60a5fa))",
  wait: "var(--warning-foreground, var(--warning, #f59e0b))",
  bad: "var(--error-foreground, var(--destructive, #ef4444))",
  good: "var(--success-foreground, var(--success, #10b981))",
};
const STATUSES = ["work", "wait", "bad", "good"] as const;

export type ThemeSample = Readonly<Record<keyof typeof SOURCES, Rgb>>;

export interface FleetLook {
  /** `raised` is what a surface is mixed with to stand out from the canvas. */
  readonly colors: Readonly<Record<"bg" | "fg" | "raised" | "hot" | "onHot" | (typeof STATUSES)[number] | "violet" | "amber", Rgb>>;
  readonly amounts: {
    /** How many times as much of `raised` a surface takes. */
    readonly lift: number;
    /** The least share of the text colour that grey text needs, from 0 to 1. */
    readonly faint: number;
    /** How strong shadows are. */
    readonly shade: number;
  };
}

/** Two colours that no status in the theme stands for, on a dark and on a light theme. They tell projects apart. */
const VIOLET: readonly [Rgb, Rgb] = [
  [192, 163, 255],
  [104, 72, 190],
];
const AMBER: readonly [Rgb, Rgb] = [
  [247, 180, 120],
  [164, 84, 16],
];
/** A little above the minimum, because smoothed letters lose some of their strength. */
const GOAL = 4.7;
/** The most of a state's colour that the stylesheets lay behind text. */
const WASH = 0.2;

/** The smallest share from `start` up that passes, or all of it. */
function least(start: number, passes: (share: number) => boolean): number {
  for (let share = start; share < 1; share += 0.02) if (passes(share)) return share;
  return 1;
}

/** The look on one canvas colour, and whether every text reads there. */
function lookOn(bg: Rgb, theme: ThemeSample, light: boolean, useCard: boolean) {
  const { text, card, hot, onHot } = theme;
  const first = readable(text, useCard ? [bg, card] : [bg]);
  const surface = light ? (useCard ? card : mix(bg, first, 0.05)) : mix(bg, first, 0.12);
  const washed = (color: Rgb) => mix(surface, color, WASH);
  const passes = (color: Rgb, unders: ReadonlyArray<Rgb>) => unders.every((under) => contrast(color, under) >= GOAL);
  // A status sits on the canvas, on a card, and on a wash of itself, which moves along with it.
  const isMark = (color: Rgb) => passes(color, [bg, surface, washed(color)]);
  const end = luminance(first) > luminance(bg) ? WHITE : BLACK;
  const marked = (color: Rgb) => mix(color, end, least(0, (share) => isMark(mix(color, end, share))));
  const [work, wait, bad, good, violet, amber] = [...STATUSES.map((name) => theme[name]), VIOLET[light ? 1 : 0], AMBER[light ? 1 : 0]].map(marked) as [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb];
  // A card with news has a wash of its state, and a pressed button is a shade of the text.
  const unders = [bg, surface, mix(surface, first, 0.16), ...[work, wait, bad, good].map(washed)];
  const fg = readable(first, unders);
  const raised = light ? surface : first;
  const accent = readable(hot, [bg, surface]);
  const look: FleetLook = {
    colors: { bg, fg, raised, hot: accent, onHot: readable(onHot, [accent]), work, wait, bad, good, violet, amber },
    amounts: {
      lift: light ? 12 : 1,
      faint: least(0.62, (share) => passes(mix(bg, fg, share), unders)),
      shade: light ? 0.35 : 1,
    },
  };
  return { look, reads: passes(fg, unders) && passes(accent, [bg, surface]) &&[work, wait, bad, good, violet, amber].every(isMark) };
}

/** The canvas's colours for one theme, with every text moved until it reads on the canvas and on a card. */
export function lookOf(theme: ThemeSample, light: boolean): FleetLook {
  // A light theme steps the canvas back, so its bright cards stand out from it.
  const start = light ? mix(theme.page, theme.text, 0.05) : theme.page;
  // On a mid-tone page no text reads well. The canvas need not match T3's page, so it moves instead.
  const away = luminance(readable(theme.text, [start])) > luminance(start) ? BLACK : WHITE;
  for (let share = 0; share < 1; share += 0.04) {
    // Some themes have cards that no single text colour can share with the page. Those cards stay out.
    for (const useCard of light ? [true, false] : [false]) {
      const { look, reads } = lookOn(mix(start, away, share), theme, light, useCard);
      if (reads) return look;
    }
  }
  return lookOn(away, theme, light, false).look;
}

const readTheme = (): ThemeSample | null =>
  withColors((read, behind) => {
    const page = read(SOURCES.page, behind);
    const colors = Object.entries(SOURCES).map(([name, source]) => [name, name === "page" ? page : read(source, page)]);
    return Object.fromEntries(colors) as unknown as ThemeSample;
  });

/**
 * How to paint the theme's own picture, or null for a theme without one.
 * Some themes place it on the page itself, with a veil and a size of their own, and the canvas copies that.
 */
function pictureOf(root: HTMLElement) {
  const style = getComputedStyle(root);
  if (["", "none"].includes(style.getPropertyValue("--theme-background-image").trim())) return null;
  const image = "var(--theme-background-image)";
  if (!style.backgroundImage.includes("url(")) {
    return { image, size: "cover", position: "center", repeat: "no-repeat", veiled: false };
  }
  // The address can hold the whole picture, so the variable stands in for it.
  const layers = style.backgroundImage.replace(/url\((?:"[^"]*"|[^)]*)\)/g, image);
  return {
    image: layers,
    size: style.backgroundSize,
    position: style.backgroundPosition,
    repeat: style.backgroundRepeat,
    veiled: layers !== image,
  };
}

/** Follows the theme. `onChange` gets "light" or "dark" now, and after every change of colour. Returns what ends it. */
export function followTheme(element: HTMLElement, onChange: (theme: "light" | "dark") => void): () => void {
  const root = document.documentElement;
  let last = "";
  const apply = () => {
    const light = !root.classList.contains("dark");
    const sample = readTheme();
    const picture = pictureOf(root);
    const signature = JSON.stringify([light, sample, picture]);
    if (!sample || signature === last) return;
    last = signature;
    const { colors, amounts } = lookOf(sample, light);
    element.dataset.theme = light ? "light" : "dark";
    for (const [name, color] of Object.entries(colors)) element.style.setProperty(`--fleet-${name}`, `rgb(${color.map(Math.round).join(" ")})`);
    element.style.setProperty("--fleet-lift", String(amounts.lift));
    element.style.setProperty("--fleet-faint", `${(amounts.faint * 100).toFixed(1)}%`);
    element.style.setProperty("--fleet-shade", String(amounts.shade));
    // ./theme.css paints the picture, and lets the panels over it go clear.
    if (picture) element.dataset.picture = picture.veiled ? "veiled" : "plain";
    else delete element.dataset.picture;
    for (const [name, value] of Object.entries(picture ?? {})) {
      if (typeof value === "string") element.style.setProperty(`--fleet-picture-${name}`, value);
    }
    onChange(light ? "light" : "dark");
  };
  apply();
  return onThemeChange(apply);
}
