import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "../../core/config";
import { BLACK, shadeFor, WHITE, type Rgb } from "../../core/readable";
import { reportFault } from "../../kernel/slot";
import {
  AUTOMATIC_FALLBACK,
  copyOf,
  keepCopy,
  useThemeBackground,
  useWallpapers,
  type Tone,
  type Wallpaper,
} from "./store";

// Hills and lines are drawn in the theme's own colours, so they change with it.
const RIDGES = [
  "M0 300 C120 250 210 290 330 240 S560 180 690 240 S900 300 1000 230 V625 H0Z",
  "M0 380 C140 330 250 390 380 330 S610 290 720 350 S920 380 1000 320 V625 H0Z",
  "M0 460 C110 430 260 480 400 420 S640 400 780 450 S930 470 1000 430 V625 H0Z",
  "M0 545 C170 500 300 560 470 510 S740 500 860 540 S960 550 1000 530 V625 H0Z",
];

function Ridgeline() {
  return (
    <svg viewBox="0 0 1000 625" preserveAspectRatio="xMidYMid slice" className="fy-ridgeline">
      <circle cx="720" cy="190" r="58" />
      {RIDGES.map((path, index) => (
        <path key={path} d={path} data-depth={index} />
      ))}
    </svg>
  );
}

function contourPath(level: number): string {
  const points = Array.from({ length: 41 }, (_, index) => {
    const x = index * 25;
    const wave =
      Math.sin(index / 5 + level / 3) * 34 +
      Math.sin(index / 2.3 - level / 2) * 11 +
      Math.cos(index / 9 + level / 6) * 46;
    return `${x} ${(level * 30 - 60 + wave).toFixed(1)}`;
  });
  return `M${points.join("L")}`;
}

const CONTOURS = Array.from({ length: 26 }, (_, level) => contourPath(level));

function Contour() {
  return (
    <svg viewBox="0 0 1000 625" preserveAspectRatio="xMidYMid slice" className="fy-contour">
      {CONTOURS.map((path, index) => (
        <path key={path} d={path} data-major={index % 5 === 0} />
      ))}
    </svg>
  );
}

interface Shade {
  readonly dark: number;
  readonly light: number;
}

// The faintest text that sits straight on a photo, in each tone.
const ON_DARK: Rgb = [218, 221, 230];
const ON_LIGHT: Rgb = [46, 48, 58];

/** Each photo is read once. Reading it means decoding it a second time, and Home is opened all day. */
const shades = new Map<string, Shade>();
const FIRST_SHADE: Shade = { dark: 0.3, light: 0.4 };

/** Reads the part of a photo behind the greeting, and how much shade that text needs on it. */
function shadeOf(image: HTMLImageElement): Shade {
  const canvas = document.createElement("canvas");
  const width = (canvas.width = 48);
  const height = (canvas.height = 24);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return { dark: 0.5, light: 0.6 };
  const { naturalWidth, naturalHeight } = image;
  context.drawImage(image, naturalWidth * 0.15, 0, naturalWidth * 0.7, naturalHeight * 0.55, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const pixels: Rgb[] = [];
  for (let at = 0; at < data.length; at += 4) pixels.push([data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0]);
  return { dark: shadeFor(pixels, BLACK, ON_DARK), light: shadeFor(pixels, WHITE, ON_LIGHT) };
}

/** A photo, then the copy of it kept in the page, then drawn hills. The place is never left empty. */
function Photo({
  wallpaper: { name, url },
  onShade,
}: {
  readonly wallpaper: Wallpaper;
  readonly onShade?: (shade: Shade) => void;
}) {
  const [source, setSource] = useState<string | null>(url);
  if (source === null) return <Ridgeline />;
  return (
    <img
      src={source}
      alt=""
      draggable={false}
      onLoad={(event) => {
        keepCopy(url);
        if (!onShade) return;
        const shade = shades.get(url) ?? shadeOf(event.currentTarget);
        shades.set(url, shade);
        onShade(shade);
      }}
      onError={() => {
        const copy = copyOf(url);
        if (copy && copy !== source) {
          setSource(copy);
          return;
        }
        reportFault("wallpaper images", new Error(`${name} could not be loaded, so hills stand in for it.`));
        setSource(null);
      }}
    />
  );
}

export function WallpaperArt({
  wallpaper,
  onShade,
}: {
  readonly wallpaper: Wallpaper;
  readonly onShade?: (shade: Shade) => void;
}) {
  if (wallpaper.id === "ridgeline") return <Ridgeline />;
  if (wallpaper.id === "contour") return <Contour />;
  if (wallpaper.kind === "theme") return <div className="fy-theme-background" />;
  return <Photo key={wallpaper.url} wallpaper={wallpaper} {...(onShade ? { onShade } : {})} />;
}

function Layer({ wallpaper }: { readonly wallpaper: Wallpaper }) {
  const [{ dark, light }, setShade] = useState<Shade>(() => shades.get(wallpaper.url) ?? FIRST_SHADE);
  const style = { "--fy-shade-dark": `${dark * 100}%`, "--fy-shade-light": `${light * 100}%` } as CSSProperties;
  return (
    <div className="fy-wall" aria-hidden="true" style={style}>
      <WallpaperArt key={wallpaper.id} wallpaper={wallpaper} onShade={setShade} />
      <div className="fy-wall-veil" />
    </div>
  );
}

// Whether the new thread page is on screen. The headline reports it when it mounts.
let homeCount = 0;
const homeListeners = new Set<() => void>();
const setHome = (change: number) => {
  homeCount += change;
  for (const listener of homeListeners) listener();
};

export function useReportHome() {
  useEffect(() => {
    setHome(1);
    return () => setHome(-1);
  }, []);
}

export function useOnHome(): boolean {
  return useSyncExternalStore(
    (listener) => {
      homeListeners.add(listener);
      return () => {
        homeListeners.delete(listener);
      };
    },
    () => homeCount > 0,
  );
}

/** The wallpaper in use. Automatic means the theme's own picture, when it has one. */
export function useActiveWallpaper(): Wallpaper | null {
  const { features, wallpaper } = useConfig();
  const wallpapers = useWallpapers();
  const themed = useThemeBackground();
  if (!features.wallpaper) return null;
  const automatic = themed ? "theme" : AUTOMATIC_FALLBACK;
  const wanted = wallpaper.active === "auto" ? automatic : wallpaper.active;
  const found = wallpapers.find(({ id }) => id === wanted) ?? null;
  return found?.kind === "theme" && !themed ? null : found;
}

export function useTone(wallpaper: Wallpaper | null): Tone {
  const { tone } = useConfig().glass;
  return tone === "auto" ? (wallpaper?.tone ?? "theme") : tone;
}

/** T3's main area. It is replaced when the route changes, so this follows it. */
function useMainElement(): HTMLElement | null {
  const [main, setMain] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const find = () =>
      setMain(document.querySelector<HTMLElement>('main[data-slot="sidebar-inset"]'));
    find();
    const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]');
    if (!wrapper) return;
    const observer = new MutationObserver(find);
    observer.observe(wrapper, { childList: true });
    return () => observer.disconnect();
  }, []);
  return main;
}

/** Puts the wallpaper behind T3's own pages. */
export function WallpaperHost() {
  const config = useConfig();
  const onHome = useOnHome();
  const wallpaper = useActiveWallpaper();
  const main = useMainElement();
  // A theme with a picture already places it on T3's pages, so Automatic leaves that to the theme.
  const byTheme = config.wallpaper.active === "auto" && wallpaper?.kind === "theme";
  const shown =
    wallpaper !== null && !byTheme && (onHome || config.wallpaper.show === "everywhere");
  useEffect(() => {
    if (!shown || !main) return;
    main.dataset.foyerWall = onHome ? "home" : "chat";
    return () => {
      delete main.dataset.foyerWall;
    };
  }, [shown, main, onHome]);
  return shown && main ? createPortal(<Layer wallpaper={wallpaper} />, main) : null;
}

/** Puts the wallpaper behind one of Foyer's pages. */
export function PageWallpaper() {
  const { show } = useConfig().wallpaper;
  const wallpaper = useActiveWallpaper();
  return wallpaper && show !== "home" ? <Layer wallpaper={wallpaper} /> : null;
}
