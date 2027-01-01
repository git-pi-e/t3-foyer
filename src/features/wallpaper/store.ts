// The wallpapers on offer, and the user's own images in this browser's database.
import { useSyncExternalStore } from "react";

import { whenIdle } from "../../ui/idle";
import { onThemeChange } from "../../ui/theme-watch";

import coastThumb from "../../assets/thumbs/coast.jpg?inline";
import harborThumb from "../../assets/thumbs/harbor.jpg?inline";
import mistThumb from "../../assets/thumbs/mist.jpg?inline";
import orbitThumb from "../../assets/thumbs/orbit.jpg?inline";
import valleyThumb from "../../assets/thumbs/valley.jpg?inline";
import coast from "../../assets/wallpapers/coast.jpg";
import harbor from "../../assets/wallpapers/harbor.jpg";
import mist from "../../assets/wallpapers/mist.jpg";
import orbit from "../../assets/wallpapers/orbit.jpg";
import valley from "../../assets/wallpapers/valley.jpg";

export type Tone = "dark" | "light" | "theme";

export interface Wallpaper {
  readonly id: string;
  readonly name: string;
  readonly kind: "photo" | "drawn" | "theme";
  readonly url: string;
  /** A small version for the header and the settings. The full photo takes 9 MB once it is decoded. */
  readonly thumb?: string;
  /** Whether text on it should be light or dark, or follow the theme. */
  readonly tone: Tone;
  readonly custom: boolean;
}

const BUILT_IN: ReadonlyArray<Wallpaper> = [
  { id: "harbor", name: "Harbor", kind: "photo", url: harbor, thumb: harborThumb, tone: "dark", custom: false },
  { id: "valley", name: "Valley", kind: "photo", url: valley, thumb: valleyThumb, tone: "dark", custom: false },
  { id: "coast", name: "Coast", kind: "photo", url: coast, thumb: coastThumb, tone: "dark", custom: false },
  { id: "orbit", name: "Orbit", kind: "photo", url: orbit, thumb: orbitThumb, tone: "dark", custom: false },
  { id: "mist", name: "Mist", kind: "photo", url: mist, thumb: mistThumb, tone: "light", custom: false },
  { id: "ridgeline", name: "Ridgeline", kind: "drawn", url: "", tone: "theme", custom: false },
  { id: "contour", name: "Contour", kind: "drawn", url: "", tone: "theme", custom: false },
  { id: "theme", name: "Theme background", kind: "theme", url: "", tone: "theme", custom: false },
];

interface StoredImage {
  readonly id: string;
  readonly name: string;
  readonly blob: Blob;
  /** A small version. Images saved before Foyer made these get one the next time they are loaded. */
  readonly thumb?: Blob;
  readonly tone: Tone;
}

const DATABASE = "foyer";
const STORE = "wallpapers";
const MAX_EDGE = 2_560;
const THUMB_EDGE = 240;

let wallpapers: ReadonlyArray<Wallpaper> = BUILT_IN;
const listeners = new Set<() => void>();

function publish(next: ReadonlyArray<Wallpaper>) {
  wallpapers = next;
  for (const listener of listeners) listener();
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The image store did not open."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? new Error("The image was not saved."));
      transaction.onabort = () => reject(transaction.error ?? new Error("The image was not saved."));
    });
  } finally {
    database.close();
  }
}

const present = ({ id, name, blob, thumb, tone }: StoredImage): Wallpaper => ({
  id,
  name,
  kind: "photo",
  url: URL.createObjectURL(blob),
  ...(thumb ? { thumb: URL.createObjectURL(thumb) } : {}),
  tone,
  custom: true,
});

/** Loads saved images once at startup. */
export async function loadWallpapers() {
  const stored = await withStore<StoredImage[]>("readonly", (store) => store.getAll());
  publish([...BUILT_IN, ...stored.map(present)]);
  const bare = stored.filter(({ thumb }) => !thumb);
  if (bare.length > 0) whenIdle(() => void addThumbs(bare));
}

/** The header and the settings show every image small. Without a small version, each one is decoded at full size for that. */
async function addThumbs(bare: ReadonlyArray<StoredImage>) {
  for (const image of bare) {
    try {
      const bitmap = await createImageBitmap(image.blob);
      const thumb = await jpegOf(draw(bitmap, THUMB_EDGE).canvas, 0.8);
      bitmap.close();
      if (!thumb) continue;
      await withStore("readwrite", (store) => store.put({ ...image, thumb }));
      const url = URL.createObjectURL(thumb);
      publish(wallpapers.map((wallpaper) => (wallpaper.id === image.id ? { ...wallpaper, thumb: url } : wallpaper)));
    } catch {
      // It stays as it is, and shows at full size as before.
    }
  }
}

// Copies of the built-in photos that live in the page.
// A preview server can stop while its window stays open, and every address from it then fails.
const copies = new Map<string, string>();

const copying = new Set<string>();

/** Keeps a copy of a photo that is on screen, while its file can still be reached. One of your own is in the page already. */
export function keepCopy(url: string) {
  if (/^(blob|data):/.test(url) || copies.has(url) || copying.has(url)) return;
  copying.add(url);
  whenIdle(async () => {
    const response = await fetch(url).catch(() => null);
    if (response?.ok) copies.set(url, URL.createObjectURL(await response.blob()));
    copying.delete(url);
  });
}

/** A preview server can stop at any time, so with one every photo is copied. A published build keeps its files, and the photo on screen is enough. */
export function keepCopies() {
  if (!import.meta.env.DEV) return;
  for (const { url } of BUILT_IN) if (url !== "") keepCopy(url);
}

export const copyOf = (url: string): string | undefined => copies.get(url);

/** Samples a small copy, weighting the upper half where the greeting sits. */
function toneOf(context: CanvasRenderingContext2D, width: number, height: number): Tone {
  const { data } = context.getImageData(0, 0, width, height);
  let light = 0;
  let weight = 0;
  for (let index = 0; index < data.length; index += 4) {
    const row = Math.floor(index / 4 / width);
    const importance = row < height / 2 ? 2 : 1;
    const [red = 0, green = 0, blue = 0] = [data[index], data[index + 1], data[index + 2]];
    light += importance * (0.2126 * red + 0.7152 * green + 0.0722 * blue);
    weight += importance;
  }
  return light / weight > 165 ? "light" : "dark";
}

function draw(image: ImageBitmap, edge: number) {
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This image could not be read.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

const jpegOf = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/** Saves an image and returns its id. */
export async function addWallpaper(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This image could not be read. Try a JPEG, PNG or WebP file.");
  });
  try {
    const small = draw(image, 48);
    const blob = await jpegOf(draw(image, MAX_EDGE).canvas, 0.86);
    if (!blob) throw new Error("This image could not be read.");
    const thumb = await jpegOf(draw(image, THUMB_EDGE).canvas, 0.8);
    const stored: StoredImage = {
      id: `custom:${crypto.randomUUID()}`,
      name: file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "My image",
      blob,
      ...(thumb ? { thumb } : {}),
      tone: toneOf(small.context, small.canvas.width, small.canvas.height),
    };
    await withStore("readwrite", (store) => store.put(stored));
    publish([...wallpapers, present(stored)]);
    return stored.id;
  } finally {
    image.close();
  }
}

export async function removeWallpaper(id: string) {
  await withStore("readwrite", (store) => store.delete(id));
  const removed = wallpapers.find((wallpaper) => wallpaper.id === id);
  if (removed) for (const url of [removed.url, removed.thumb]) if (url) URL.revokeObjectURL(url);
  publish(wallpapers.filter((wallpaper) => wallpaper.id !== id));
}

export function useWallpapers(): ReadonlyArray<Wallpaper> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => wallpapers,
  );
}

/** Foyer's own themes, each with the wallpaper it was drawn for. */
export const LOOKS: ReadonlyArray<{ readonly id: string; readonly wallpaper: string; readonly detail: string }> = [
  { id: "foyer", wallpaper: "harbor", detail: "Pastel dawn, or a deep evening in dark mode" },
  { id: "foyer-coast", wallpaper: "coast", detail: "Sea glass and sand" },
  { id: "foyer-valley", wallpaper: "valley", detail: "Moss, straw and late sun" },
  { id: "foyer-orbit", wallpaper: "orbit", detail: "Ice blue, or near black in dark mode" },
];

/** The wallpaper that belongs to the theme: its own picture, the one Foyer drew it for, or Harbor. */
function readAutomatic(): string {
  const { documentElement } = document;
  const picture = getComputedStyle(documentElement).getPropertyValue("--theme-background-image").trim();
  if (picture !== "" && picture !== "none") return "theme";
  return LOOKS.find(({ id }) => id === documentElement.dataset.themeId)?.wallpaper ?? "harbor";
}

// Asking the browser makes it work out every pending style, so the answer is kept until the theme changes.
let automatic: string | null = null;
const automaticListeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

function followAutomatic(listener: () => void) {
  automaticListeners.add(listener);
  stopWatching ??= onThemeChange(() => {
    const next = readAutomatic();
    if (next === automatic) return;
    automatic = next;
    for (const told of [...automaticListeners]) told();
  });
  return () => {
    automaticListeners.delete(listener);
    if (automaticListeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
    automatic = null;
  };
}

/** The name of the wallpaper that Match my theme shows now. */
export function useAutomatic(): string {
  return useSyncExternalStore(followAutomatic, () => (automatic ??= readAutomatic()));
}

/** Whether the active T3 theme ships its own background image. Follows theme changes. */
export const useThemeBackground = (): boolean => useAutomatic() === "theme";
