import { useRef, type DragEvent } from "react";

import { updateConfig, useConfig } from "../../core/config";
import { Icon, IconButton, toast } from "../../ui/kit";
import { addWallpaper, useThemeBackground, useWallpapers, type Wallpaper } from "./store";
import { useActiveWallpaper, WallpaperArt } from "./Wallpaper";

export const chooseWallpaper = (id: string) =>
  updateConfig((config) => ({ ...config, wallpaper: { ...config.wallpaper, active: id } }));

/** Saves a dropped or picked image, puts it first and shows it. */
export async function importWallpaper(file: File | null | undefined) {
  if (!file) return;
  try {
    const id = await addWallpaper(file);
    updateConfig((config) => ({
      ...config,
      features: { ...config.features, wallpaper: true },
      wallpaper: {
        ...config.wallpaper,
        active: id,
        order: [id, ...config.wallpaper.order].slice(0, 24),
      },
    }));
  } catch (error) {
    toast(error instanceof Error ? error.message : "The image could not be added.");
  }
}

export function WallpaperThumb({ wallpaper }: { readonly wallpaper: Wallpaper }) {
  return (
    <span className="fy-thumb" aria-hidden="true">
      <WallpaperArt wallpaper={{ ...wallpaper, url: wallpaper.thumb ?? wallpaper.url }} />
    </span>
  );
}

export function AddWallpaper({ children }: { readonly children?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      {children ? (
        <button
          type="button"
          data-slot="button"
          className="fy-button fy-button-pill"
          onClick={() => input.current?.click()}
        >
          <Icon name="upload" size={15} />
          {children}
        </button>
      ) : (
        <IconButton label="Add a wallpaper" icon="plus" onClick={() => input.current?.click()} />
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        hidden
        onChange={(event) => {
          void importWallpaper(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
    </>
  );
}

const SHOWN = 4;

/** The row of round thumbnails in the header. */
export function WallpaperSwitcher() {
  const { features, wallpaper } = useConfig();
  const all = useWallpapers();
  const themed = useThemeBackground();
  const current = useActiveWallpaper()?.id;
  if (!features.wallpaper || !features.wallpaperSwitcher) return null;
  const offered = wallpaper.order
    .flatMap((id) => all.find((entry) => entry.id === id) ?? [])
    .filter(({ kind }) => kind !== "theme" || themed);
  const active = offered.find(({ id }) => id === current);
  // The active one always shows, even when it sits further down the list.
  const shown = offered.slice(0, SHOWN);
  if (active && !shown.includes(active)) shown[SHOWN - 1] = active;
  return (
    <div
      className="fy-switcher"
      role="group"
      aria-label="Wallpaper"
      onDragOver={(event: DragEvent) => event.preventDefault()}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        void importWallpaper(event.dataTransfer.files[0]);
      }}
    >
      {shown.map((entry) => (
        <button
          key={entry.id}
          type="button"
          aria-label={entry.name}
          aria-pressed={entry.id === current}
          title={entry.name}
          onClick={() => chooseWallpaper(entry.id)}
        >
          <WallpaperThumb wallpaper={entry} />
        </button>
      ))}
      <IconButton
        label="No wallpaper"
        icon="imageOff"
        aria-pressed={wallpaper.active === "none"}
        onClick={() => chooseWallpaper("none")}
      />
      <AddWallpaper />
    </div>
  );
}
