// Keeps text readable on any theme's colours. Pure maths, so it runs in plain Node tests.
// Text comes first: each colour is picked for the surface it sits on.
// Foyer's own tints and glass then shrink as far as that text needs.

export type Rgb = readonly [number, number, number];

export const WHITE: Rgb = [255, 255, 255];
export const BLACK: Rgb = [0, 0, 0];

/** The WCAG AA minimum for small text. Black or white reaches it on every colour there is. */
export const MINIMUM = 4.5;
/** What a moved colour aims for. The room above the minimum covers two effects on top of each other. */
const TARGET = 4.9;
/** What text keeps under a tint, for the same reason. */
const UNDER_TINT = 4.75;

const linear = (value: number) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};

export const luminance = ([red, green, blue]: Rgb) =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** `share` of `over` laid on `under`. */
export const mix = (under: Rgb, over: Rgb, share: number): Rgb => [
  under[0] + (over[0] - under[0]) * share,
  under[1] + (over[1] - under[1]) * share,
  under[2] + (over[2] - under[2]) * share,
];

const worst = (color: Rgb, backgrounds: ReadonlyArray<Rgb>) =>
  Math.min(...backgrounds.map((background) => contrast(color, background)));

const STEPS = 25;

/**
 * Returns the colour itself when it already reads on every background.
 * Otherwise moves it toward white or black, whichever needs the smaller step.
 */
export function readable(color: Rgb, backgrounds: ReadonlyArray<Rgb>, target = TARGET): Rgb {
  let best = color;
  let bestRatio = worst(color, backgrounds);
  if (bestRatio >= target) return color;
  for (let step = 1; step <= STEPS; step += 1) {
    for (const end of [WHITE, BLACK]) {
      const option = mix(color, end, step / STEPS);
      const ratio = worst(option, backgrounds);
      if (ratio > bestRatio) [best, bestRatio] = [option, ratio];
    }
    if (bestRatio >= target) return best;
  }
  return best;
}

/** Picks a colour for every background when one exists, and for the main one when none does. */
function pick(color: Rgb, main: Rgb, others: ReadonlyArray<Rgb>, target = TARGET): Rgb {
  const forAll = readable(color, [main, ...others], target);
  return contrast(forAll, main) >= MINIMUM ? forAll : readable(color, [main], target);
}

/**
 * The largest share of a tint, up to `wanted`, that keeps every text readable on the surface.
 * `strength` is for text that is itself partly see-through.
 */
export function limit(
  texts: ReadonlyArray<Rgb>,
  surface: Rgb,
  tints: ReadonlyArray<Rgb>,
  wanted: number,
  strength = 1,
): number {
  for (let step = STEPS; step > 0; step -= 1) {
    const share = (wanted * step) / STEPS;
    const surfaces = tints.map((tint) => mix(surface, tint, share));
    const reads = (text: Rgb) => surfaces.every((back) => contrast(mix(back, text, strength), back) >= UNDER_TINT);
    if (texts.every(reads)) return share;
  }
  return 0;
}

/** How much black or white over a photo makes text read on all but its few most extreme pixels. */
export function shadeFor(pixels: ReadonlyArray<Rgb>, veil: Rgb, text: Rgb): number {
  const byLight = [...pixels].sort((a, b) => luminance(a) - luminance(b));
  const at = Math.floor((byLight.length - 1) * (luminance(veil) < 0.5 ? 0.96 : 0.04));
  const hardest = byLight[at] ?? WHITE;
  for (let share = 0; share < 0.9; share += 0.02) {
    if (contrast(text, mix(hardest, veil, share)) >= TARGET) return share;
  }
  return 0.9;
}

export interface ThemeColors {
  readonly background: Rgb;
  readonly foreground: Rgb;
  readonly muted: Rgb;
  readonly card: Rgb;
  readonly composer: Rgb;
  /** The composer in a chat, where the page shows through it as far as T3's Glass setting says. */
  readonly composerOnPage: Rgb;
  readonly popover: Rgb;
  readonly popoverForeground: Rgb;
  readonly primary: Rgb;
  readonly primaryForeground: Rgb;
  readonly good: Rgb;
  readonly warn: Rgb;
  readonly bad: Rgb;
  readonly sidebar: Rgb;
  readonly sidebarForeground: Rgb;
  readonly sidebarMuted: Rgb;
  readonly sidebarHover: Rgb;
  /** The five patches of colour in the sidebar, as they look on top of it. */
  readonly glow1: Rgb;
  readonly glow2: Rgb;
  readonly glow3: Rgb;
  readonly glow4: Rgb;
  readonly glow5: Rgb;
  /** The three colours that run through bars and the current sidebar item. */
  readonly ribbon1: Rgb;
  readonly ribbon2: Rgb;
  readonly ribbon3: Rgb;
  /** T3's own colours for words such as Done, Approval and Failed. */
  readonly goodWord: Rgb;
  readonly warnWord: Rgb;
  readonly badWord: Rgb;
  readonly infoWord: Rgb;
  readonly toolbarControl: Rgb;
  readonly toolbarControlHover: Rgb;
  readonly toolbarControlForeground: Rgb;
}

export interface SafeTheme {
  readonly colors: Readonly<Record<string, Rgb>>;
  /** From 0 to 1. Most are the share of a tint. "glow" and "accent-fade" scale a whole effect. */
  readonly shares: Readonly<Record<string, number>>;
}

// What each effect uses when the theme leaves room for it.
const SOFT = 0.07;
const HOVER = 0.16;
const TINT = 0.24;
const GLASS = 0.16;
const COMPOSER_GLASS = 0.32;
const SCRIM_GAP = 0.3;
const ACCENT = 0.13;
const CURRENT = 0.3;
const CHOSEN = 0.09;
const TRACK = 0.08;
const HEAD_COUNT = 0.18;

const ANY_PICTURE = [WHITE, BLACK];
const through = (surface: Rgb, share: number) => ANY_PICTURE.map((color) => mix(surface, color, share));

/** `pictured` says that theme-coloured glass has a picture behind it, which can be any colour. */
export function safeTheme(theme: ThemeColors, pictured: boolean): SafeTheme {
  const { background, card, composer, popover, sidebar, primary, good, warn, bad } = theme;
  const hues = [good, primary, warn, bad];

  const glass = pictured ? through(card, GLASS) : [];
  const fg = pick(theme.foreground, card, glass);
  const onSoft = mix(card, fg, SOFT);
  const muted = pick(theme.muted, card, [onSoft, ...glass]);
  const goodText = pick(good, card, [onSoft, ...glass]);
  const tint = limit([fg], card, hues, TINT);
  const tag = (hue: Rgb) => readable(mix(fg, hue, 0.32), [mix(card, hue, tint)]);

  const patch = pictured ? through(background, SCRIM_GAP) : [];
  const pageFg = pick(theme.foreground, background, patch);
  const pageMuted = pick(theme.muted, background, patch);

  // T3's own sidebar text takes these colours too while the glow is on, so the glow can stay.
  const glows = [theme.glow1, theme.glow2, theme.glow3, theme.glow4, theme.glow5];
  // It draws the titles of read threads at three quarters, so the main colour gets some room to spare.
  const sideFg = pick(theme.sidebarForeground, sidebar, glows, 7);
  const sideMuted = pick(theme.sidebarMuted, sidebar, glows);
  const sideAccent = pick(primary, sidebar, glows);
  const sideWords = [theme.goodWord, theme.warnWord, theme.badWord, theme.infoWord].map((word) =>
    pick(word, sidebar, glows),
  );
  const glow = limit([sideFg, sideMuted, sideAccent, ...sideWords], sidebar, glows, 1);
  const sideSurfaces = [sidebar, ...glows.map((color) => mix(sidebar, color, glow))];
  const onSidebar = (tints: ReadonlyArray<Rgb>, wanted: number) =>
    Math.min(...sideSurfaces.map((surface) => limit([sideFg, sideMuted], surface, tints, wanted)));
  const sideSoft = onSidebar([sideFg], SOFT);
  const hoverReads = worst(sideFg, [theme.sidebarHover]) >= MINIMUM && worst(sideMuted, [theme.sidebarHover]) >= MINIMUM;

  const popFg = readable(theme.popoverForeground, [popover]);
  const popMuted = pick(theme.muted, popover, [mix(popover, popFg, SOFT), mix(popover, primary, CHOSEN)]);

  // The composer sits on any wallpaper, and T3's own text in it takes these colours there.
  const behindComposer = [
    ...hues.map((hue) => mix(composer, hue, ACCENT)),
    ...through(composer, COMPOSER_GLASS),
  ];
  // T3 thins some of these out further, so they start from more than the minimum.
  const composerFg = pick(theme.foreground, composer, behindComposer, 7);
  const composerMuted = pick(theme.muted, composer, behindComposer, 5.6);
  const composerTexts = [composerFg, composerMuted];
  const { composerOnPage } = theme;
  const modeFg = pick(theme.foreground, composerOnPage, hues.map((hue) => mix(composerOnPage, hue, ACCENT)));
  const accent = Math.min(
    limit(composerTexts, composer, hues, ACCENT),
    limit([modeFg], composerOnPage, hues, ACCENT),
  );
  const modeTracks = [composerOnPage, ...hues.map((hue) => mix(composerOnPage, hue, accent))].map((surface) =>
    limit([modeFg], surface, [modeFg], TRACK),
  );
  const glassShare = Math.min(
    limit([composerMuted], composer, ANY_PICTURE, COMPOSER_GLASS),
    // The model's name is drawn at four fifths.
    limit([composerFg], composer, ANY_PICTURE, COMPOSER_GLASS, 0.8),
  );
  const tracks = [
    composer,
    ...hues.map((hue) => mix(composer, hue, accent)),
    ...through(composer, glassShare),
  ].map((surface) => limit([composerFg], surface, [composerFg], TRACK));

  const { toolbarControl: control, toolbarControlHover: controlHover } = theme;
  const headFg = pick(theme.toolbarControlForeground, control, [controlHover]);

  // Dark themes often use black for popovers, which would sink into a dark track.
  const selected = luminance(background) < 0.18 ? mix(popover, theme.foreground, 0.2) : popover;

  return {
    colors: {
      fg,
      muted,
      good: goodText,
      "tag-good": tag(good),
      "tag-ask": tag(primary),
      "tag-warn": tag(warn),
      "tag-bad": tag(bad),
      page: background,
      "page-fg": pageFg,
      "page-muted": pageMuted,
      "side-fg": sideFg,
      "side-muted": sideMuted,
      "side-accent": sideAccent,
      "side-good": sideWords[0]!,
      "side-warn": sideWords[1]!,
      "side-bad": sideWords[2]!,
      "side-info": sideWords[3]!,
      "side-hover": hoverReads ? theme.sidebarHover : mix(sidebar, sideFg, sideSoft),
      "pop-fg": popFg,
      "pop-muted": popMuted,
      "on-primary": readable(theme.primaryForeground, [primary]),
      "mode-fg": modeFg,
      "composer-fg": composerFg,
      "composer-muted": composerMuted,
      selected,
      "selected-fg": readable(theme.foreground, [selected]),
      "head-fg": headFg,
      "head-hover": contrast(headFg, controlHover) >= MINIMUM ? controlHover : control,
    },
    shares: {
      soft: limit([fg, muted, goodText], card, [fg], SOFT),
      hover: limit([fg], card, [fg], HOVER),
      tint,
      solid: 1 - limit([fg, muted, goodText], card, ANY_PICTURE, GLASS),
      scrim: 1 - limit([pageFg, pageMuted], background, ANY_PICTURE, SCRIM_GAP),
      "side-soft": sideSoft,
      "side-current": onSidebar([theme.ribbon1, theme.ribbon2, theme.ribbon3], CURRENT),
      glow,
      "pop-soft": limit([popFg, popMuted], popover, [popFg], SOFT),
      "pop-hover": limit([popFg], popover, [popFg], HOVER),
      "pop-tint": limit([popFg], popover, hues, TINT),
      "pop-chosen": limit([popFg, popMuted], popover, [primary], CHOSEN),
      "composer-solid": 1 - glassShare,
      "accent-fade": accent / ACCENT,
      track: Math.min(...tracks),
      "mode-track": Math.min(...modeTracks),
      "head-count": limit([headFg], control, [headFg], HEAD_COUNT),
    },
  };
}
