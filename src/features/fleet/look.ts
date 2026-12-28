// Gives Fleet the active T3 theme, both to its stylesheet and to what it draws on a canvas.
import { BLACK, contrast, luminance, mix, readable, WHITE, type Rgb } from "../../core/readable";
import { withColors } from "../../ui/read-colors";
import { amountsOf, deepen, recipeOf, type Amounts, type Kind, type Source, type Status } from "./tint";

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
  readonly colors: Readonly<Record<Source, Rgb>>;
  readonly amounts: Amounts;
}

// Colours of Fleet's own that no status in the theme stands for. They tell projects apart.
const OWN: ReadonlyArray<Rgb> = [
  [192, 163, 255],
  [247, 180, 120],
];
/** A little above the minimum, because smoothed letters lose some of their strength. */
const GOAL = 4.7;

/** The smallest share from `start` up that passes, or all of it. */
function least(start: number, passes: (share: number) => boolean): number {
  for (let share = start; share < 1; share += 0.02) if (passes(share)) return share;
  return 1;
}

/** The look on one canvas colour, and whether plain text reads on everything there. */
function lookOn(bg: Rgb, theme: ThemeSample, light: boolean, useCard: boolean) {
  const { text, card, hot, onHot } = theme;
  const first = readable(text, useCard ? [bg, card] : [bg]);
  const surface = light ? (useCard ? card : mix(bg, first, 0.05)) : mix(bg, first, 0.12);
  // A card that needs attention has a wash in its corner, and a pressed button is a shade of the text.
  const unders = [bg, surface, mix(surface, first, 0.16), ...STATUSES.map((status) => mix(surface, theme[status], 0.2))];
  const fg = readable(first, unders);
  const reads = (color: Rgb) => unders.every((under) => contrast(color, under) >= GOAL);
  const settle = least(0, (share) =>
    OWN.every((own) => {
      const color = mix(light ? deepen(own) : own, fg, share);
      // Its card has a wash of the same colour right behind it.
      return reads(color) && contrast(color, mix(surface, color, 0.2)) >= GOAL;
    }),
  );
  const raised = light ? surface : fg;
  const accent = readable(hot, [bg, surface]);
  // A status sits on the canvas, on a card, and on a wash of itself.
  const status = (name: Status) => readable(theme[name], [bg, surface, mix(surface, theme[name], 0.28)], GOAL);
  const look: FleetLook = {
    colors: {
      bg,
      fg,
      raised,
      hot: accent,
      onHot: readable(onHot, [accent]),
      work: status("work"),
      wait: status("wait"),
      bad: status("bad"),
      good: status("good"),
    },
    amounts: {
      lift: light ? 12 : 1,
      faint: least(0.62, (share) => reads(mix(bg, fg, share))),
      settle,
      deep: light ? 1 : 0,
      shade: light ? 0.35 : 1,
    },
  };
  return { look, reads: reads(fg) };
}

/** Fleet's colours for one theme, with every text moved until it reads on the canvas and on a card. */
export function lookOf(theme: ThemeSample, light: boolean): FleetLook {
  // A light theme steps the canvas back, so its bright cards stand out from it.
  const start = light ? mix(theme.page, theme.text, 0.05) : theme.page;
  // On a mid-tone page no text reads well. The canvas is Fleet's own, so it moves instead.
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

let look: FleetLook | null = null;
let painted = new Map<string, string>();

const css = ([red, green, blue]: Rgb, alpha = 1) =>
  `rgb(${Math.round(red)} ${Math.round(green)} ${Math.round(blue)} / ${+alpha.toFixed(3)})`;

/** A colour from Fleet's own design, as the active theme has it. */
export function paint(color: string, kind: Kind = "bg"): string {
  const id = `${kind} ${color}`;
  const known = painted.get(id);
  if (known) return known;
  const recipe = look && recipeOf(color, kind);
  let result = color;
  if (look && recipe) {
    const { colors, amounts } = look;
    const { share, alpha } = amountsOf(recipe, amounts);
    const start = amounts.deep === 1 ? (recipe.deep ?? recipe.from) : recipe.from;
    const [from, to] = [start, recipe.to].map((source) => (typeof source === "string" ? colors[source] : source));
    result = css(mix(from!, to!, share), alpha);
  }
  painted.set(id, result);
  return result;
}

/**
 * How to paint the theme's own picture, or null for a theme without one.
 * Some themes place it on the page itself, with a veil and a size of their own, and Fleet copies that.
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

/** Follows the theme. `onChange` gets "light" or "dark" now, and after every change of colour. */
export function followTheme(element: HTMLElement, onChange: (theme: "light" | "dark") => void) {
  const root = document.documentElement;
  let last = "";
  let frame = 0;
  const apply = () => {
    const light = !root.classList.contains("dark");
    const sample = readTheme();
    const picture = pictureOf(root);
    const signature = JSON.stringify([light, sample, picture]);
    if (!sample || signature === last) return;
    last = signature;
    look = lookOf(sample, light);
    painted = new Map();
    element.dataset.theme = light ? "light" : "dark";
    for (const [name, color] of Object.entries(look.colors)) element.style.setProperty(`--fleet-${name}`, css(color));
    for (const [name, amount] of Object.entries(look.amounts)) {
      const plain = name === "lift" || name === "shade";
      element.style.setProperty(`--fleet-${name}`, plain ? String(amount) : `${(amount * 100).toFixed(1)}%`);
    }
    // ./theme.css paints the picture, and lets the panels over it go clear.
    if (picture) element.dataset.picture = picture.veiled ? "veiled" : "plain";
    else delete element.dataset.picture;
    for (const [name, value] of Object.entries(picture ?? {})) {
      if (typeof value === "string") element.style.setProperty(`--fleet-picture-${name}`, value);
    }
    onChange(light ? "light" : "dark");
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(apply);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(root, { attributes: true });
  observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  apply();
}
