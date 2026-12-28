// Turns a colour from Fleet's own dark design into a recipe made of the active theme's colours.
// The importer writes the recipes into the stylesheet, and look.ts uses them for canvas drawing.

/** What T3 colours a thread's state with: working, needs you, failed and done. */
export type Status = "work" | "wait" | "bad" | "good";
/** The theme's page, text, raised surface, accent, the text on that accent, and its status colours. */
export type Source = "bg" | "fg" | "raised" | "hot" | "onHot" | Status;
/** Text and strokes, or surfaces and borders. */
export type Kind = "fg" | "bg";

type Rgb = readonly [number, number, number];

/** The colour `share` of the way from one to the other, with an alpha. */
export interface Recipe {
  readonly from: Source | Rgb;
  readonly to: Source | Rgb;
  readonly share: number;
  readonly alpha: number;
  /** What `from` is in a light theme: the same hue, strong enough to read on white. */
  readonly deep?: Rgb;
  /** A value from the theme that changes the share or the alpha. */
  readonly by?: Exclude<keyof Amounts, "deep">;
}

/** What look.ts works out for each theme. */
export interface Amounts {
  /** Multiplies how far a raised surface stands out. Light themes have cards brighter than the page. */
  readonly lift: number;
  /** The least strength at which grey text still reads. */
  readonly faint: number;
  /** How far an accent moves towards the text colour until it reads. */
  readonly settle: number;
  /** 1 in a light theme, where accents take their deep version, and 0 in a dark one. */
  readonly deep: number;
  /** How strong shadows are. */
  readonly shade: number;
}

// The lightness of Fleet's page and of its brightest text. Every grey sits between them.
const DARKEST = 0.065;
const BRIGHTEST = 0.95;

export function parseColor(text: string): { readonly rgb: Rgb; readonly alpha: number } | null {
  const value = text.trim().toLowerCase();
  if (value === "white") return { rgb: [255, 255, 255], alpha: 1 };
  if (value === "black") return { rgb: [0, 0, 0], alpha: 1 };
  const digits = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
  if (!digits || digits.length === 5 || digits.length === 7) return null;
  const long = digits.length < 6 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const part = (index: number) => Number.parseInt(long.slice(index, index + 2), 16);
  return { rgb: [part(0), part(2), part(4)], alpha: long.length === 8 ? part(6) / 255 : 1 };
}

function toHsl([r, g, b]: Rgb) {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;
  const range = max - min;
  if (range === 0) return { hue: 0, strength: 0, light };
  const strength = light > 0.5 ? range / (2 - max - min) : range / (max + min);
  const turn =
    max === red ? (green - blue) / range + (green < blue ? 6 : 0) : max === green ? (blue - red) / range + 2 : (red - green) / range + 4;
  return { hue: turn * 60, strength, light };
}

function fromHsl(hue: number, strength: number, light: number): Rgb {
  const channel = (offset: number) => {
    const at = (offset + hue / 30) % 12;
    return Math.round(255 * (light - strength * Math.min(light, 1 - light) * Math.max(-1, Math.min(at - 3, 9 - at, 1))));
  };
  return [channel(0), channel(8), channel(4)];
}

// The orange that means "running". Every other orange in Fleet is its accent.
const RUNNING = ["#ff9974", "#ff9155", "#ff8955", "#ff8957", "#ff9c6e"];
// And the one of a machine that is close to its limit.
const FULL = "#ff895e";

/** The status that a strong colour stands for. Fleet's plain blue becomes the theme's quiet blue, as in T3. */
function statusOf(color: string, hue: number): Status | null {
  if (RUNNING.includes(color.toLowerCase().slice(0, 7))) return "work";
  if (hue < 10 || hue > 345 || color.toLowerCase() === FULL) return "bad";
  if (hue >= 30 && hue <= 62) return "wait";
  if (hue >= 125 && hue <= 180) return "good";
  return hue >= 200 && hue <= 235 ? "work" : null;
}

const between =(value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** Null for a colour that every theme keeps, such as a faint wash of an accent. */
export function recipeOf(color: string, kind: Kind): Recipe | null {
  const parsed = parseColor(color);
  if (!parsed) return null;
  const { rgb, alpha } = parsed;
  const { hue, strength, light } = toHsl(rgb);
  if (color.trim().toLowerCase() === "#1a120e") return { from: "onHot", to: "onHot", share: 0, alpha };
  if (rgb.every((channel) => channel === 0)) return alpha < 1 ? { from: rgb, to: rgb, share: 0, alpha, by: "shade" } : null;
  const grey = strength < 0.18 || light > 0.94;
  if (grey) {
    const step = between((light - DARKEST) / (BRIGHTEST - DARKEST));
    // A white veil lightens a dark surface, and the text colour does the same job in any theme.
    if (light > 0.85 && alpha < 0.6) return { from: "fg", to: "fg", share: 0, alpha };
    if (kind === "fg") return { from: "bg", to: "fg", share: step, alpha, by: "faint" };
    if (light < 0.35) return { from: "bg", to: "raised", share: step, alpha, by: "lift" };
    return { from: "bg", to: "fg", share: step, alpha };
  }
  // Fleet's orange is its accent, so the theme's accent stands in for it, except where it means "running".
  const status = statusOf(color.trim(), hue);
  if (status === null && hue >= 10 && hue <= 25 && strength > 0.6 && light > 0.5) {
    return { from: "hot", to: "fg", share: between((light - 0.68) / 0.32, 0, 0.5), alpha };
  }
  if (light < 0.3) {
    // A dark tinted surface becomes the page with a hint of the hue. As text, a dark colour sits on a badge.
    // An accent that reads on the canvas is just as clear with the canvas colour on top of it.
    if (kind === "fg") return { from: "bg", to: "bg", share: 0, alpha };
    return { from: "bg", to: status ?? fromHsl(hue, 0.8, 0.58), share: 0.16, alpha };
  }
  if (status !== null) return { from: status, to: status, share: 0, alpha };
  return kind === "fg" || alpha === 1 ? { from: rgb, deep: deepen(rgb), to: "fg", share: 0, alpha, by: "settle" } : null;
}

const brightness = (rgb: Rgb) => {
  const [red, green, blue] = rgb.map((channel) => {
    const part = channel / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** The brightest strong colour of the same hue that has a contrast of 6 with white. */
export function deepen(rgb: Rgb): Rgb {
  const { hue, strength } = toHsl(rgb);
  for (let light = 0.5; light > 0.1; light -= 0.01) {
    const deep = fromHsl(hue, Math.max(0.65, strength * 0.85), light);
    if (1.05 / (brightness(deep) + 0.05) >= 6) return deep;
  }
  return [0, 0, 0];
}

/** The share and alpha that a recipe ends up with in one theme. */
export function amountsOf({ share, alpha, by }: Recipe, theme: Amounts): { readonly share: number; readonly alpha: number } {
  if (by === "shade") return { share, alpha: alpha * theme.shade };
  if (by === "lift") return { share: Math.min(1, share * theme.lift), alpha };
  if (by === "faint") return { share: Math.max(share, theme.faint), alpha };
  return { share: by ? theme[by] : share, alpha };
}

const percent = (share: number) => `${+(share * 100).toFixed(1)}%`;
const name = (color: Source | Rgb) =>
  typeof color === "string" ? `var(--fleet-${color})` : `rgb(${color.join(" ")})`;

/** The recipe as CSS, which does the same as amountsOf. The variables come from look.ts. */
export function toCss({ from, deep, to, share, alpha, by }: Recipe): string {
  const start = deep ? `color-mix(in srgb, ${name(deep)} var(--fleet-deep), ${name(from)})` : name(from);
  if (by === "shade") return `rgb(0 0 0 / calc(${percent(alpha)} * var(--fleet-shade)))`;
  const amount =
    by === "lift"
      ? `min(100%, calc(${percent(share)} * var(--fleet-lift)))`
      : by === "faint"
        ? `max(${percent(share)}, var(--fleet-faint))`
        : by
          ? `var(--fleet-${by})`
          : percent(share);
  const mixes = by ? by !== "lift" || share > 0 : share > 0 && from !== to;
  const solid = mixes ? `color-mix(in srgb, ${name(to)} ${amount}, ${start})` : start;
  return alpha < 1 ? `color-mix(in srgb, ${solid} ${percent(alpha)}, transparent)` : solid;
}

const COLORS = /#[0-9a-fA-F]{3,8}\b|\b(?:white|black)\b/g;
const TEXT_PROPERTY =
  /^(color|-webkit-text-fill-color|caret-color|text-decoration-color|stroke|--(fg|fleet-muted|hot|state|edge|tone|level|news))$/;

/** Rewrites every colour in one declaration. */
export const themed = (property: string, value: string) =>
  value.replace(COLORS, (color) => {
    const recipe = recipeOf(color, TEXT_PROPERTY.test(property) ? "fg" : "bg");
    return recipe ? toCss(recipe) : color;
  });
