// The one place to choose a wallpaper. The header opens it as a list, and the settings show it as it is.
import { useId, useRef, useState, type DragEvent } from "react";

import { updateConfig, useConfig, type FoyerConfig } from "../../core/config";
import { Icon, IconButton, Popover, Segmented, toast } from "../../ui/kit";
import { addWallpaper, removeWallpaper, useAutomatic, useWallpapers, type Wallpaper } from "./store";
import { usePlace, useWallpaperOf, WallpaperArt, type Place } from "./Wallpaper";

const PLACES: ReadonlyArray<{ readonly value: Place; readonly label: string }> = [
  { value: "home", label: "Home" },
  { value: "pages", label: "Pages" },
  { value: "chats", label: "Chats" },
];

const NOTES: Record<Place, string> = {
  home: "Behind the greeting and the cards.",
  pages: "Behind projects, Open Loops and the library.",
  chats: "Behind your conversations, mostly covered so that text stays easy to read.",
};

export const chooseWallpaper = (place: Place, id: string) =>
  updateConfig((config) => ({ ...config, wallpaper: { ...config.wallpaper, [place]: id } }));

/** Saves a dropped or picked image, and shows it in the place that is being chosen for. */
async function importWallpaper(place: Place, file: File | null | undefined) {
  if (!file) return;
  try {
    const id = await addWallpaper(file);
    updateConfig((config) => ({
      ...config,
      features: { ...config.features, wallpaper: true },
      wallpaper: { ...config.wallpaper, [place]: id },
    }));
  } catch (error) {
    toast(error instanceof Error ? error.message : "The image could not be added.");
  }
}

/** Where the image was on, the choice goes back to what a new Foyer has. */
const without = (wallpaper: FoyerConfig["wallpaper"], id: string): FoyerConfig["wallpaper"] => ({
  ...wallpaper,
  ...(wallpaper.home === id ? { home: "auto" } : {}),
  ...(wallpaper.pages === id ? { pages: "same" } : {}),
  ...(wallpaper.chats === id ? { chats: "none" } : {}),
});

function Thumb({ wallpaper }: { readonly wallpaper: Wallpaper | null }) {
  return (
    <span className="fy-thumb" aria-hidden="true">
      {wallpaper ? (
        <WallpaperArt wallpaper={{ ...wallpaper, url: wallpaper.thumb ?? wallpaper.url }} />
      ) : (
        <span className="fy-thumb-none">
          <Icon name="imageOff" size={18} />
        </span>
      )}
    </span>
  );
}

function Choice({
  label,
  detail = "",
  isOn,
  wallpaper,
  onChoose,
}: {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly isOn: boolean;
  readonly wallpaper: Wallpaper | null;
  readonly onChoose: () => void;
}) {
  const id = useId();
  return (
    <button type="button" aria-label={label} aria-describedby={detail ? id : undefined} aria-pressed={isOn} onClick={onChoose}>
      <Thumb wallpaper={wallpaper} />
      <span>
        {label}
        {detail ? <small id={id}>{detail}</small> : null}
      </span>
    </button>
  );
}

/** Every wallpaper there is, for one place at a time. */
export function WallpaperPicker({ first = "home", title }: { readonly first?: Place; readonly title?: string }) {
  const { wallpaper } = useConfig();
  const [place, setPlace] = useState(first);
  const all = useWallpapers();
  const automatic = useAutomatic();
  const home = useWallpaperOf("home");
  const input = useRef<HTMLInputElement>(null);
  const ids = useId();
  const chosen = wallpaper[place];
  const byTheme = all.find(({ id }) => id === automatic) ?? null;
  const themed = byTheme?.kind === "theme";
  // A theme's own picture is what Theme default shows, so it needs no second entry.
  const pictures = all.filter(({ kind }) => kind !== "theme");
  const own = pictures.filter(({ custom }) => custom);
  const choice = (entry: Wallpaper) => (
    <Choice label={entry.name} isOn={chosen === entry.id} wallpaper={entry} onChoose={() => chooseWallpaper(place, entry.id)} />
  );
  return (
    <div
      className="fy-wall-picker"
      onDragOver={(event: DragEvent) => event.preventDefault()}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        void importWallpaper(place, event.dataTransfer.files[0]);
      }}
    >
      {title ? <h2>{title}</h2> : null}
      <Segmented label="Where to show it" value={place} onChange={setPlace} options={PLACES} />
      <p className="fy-faint">{NOTES[place]}</p>
      <h3 id={`${ids}-follow`}>Follow</h3>
      <div className="fy-wall-grid" role="group" aria-labelledby={`${ids}-follow`}>
        <div>
          <Choice label="Theme default" detail={themed ? "Your theme’s picture" : "No picture"} isOn={chosen === "none" || (themed && chosen === "auto")} wallpaper={themed ? byTheme : null} onChoose={() => chooseWallpaper(place, "none")} />
        </div>
        {place === "home" ? null : (
          <div>
            <Choice label="Same as Home" detail={home?.name ?? "No picture"} isOn={chosen === "same"} wallpaper={home} onChoose={() => chooseWallpaper(place, "same")} />
          </div>
        )}
        {/* A theme with a picture needs no suggestion. While Home has the suggested one, Same as Home is the same choice. */}
        {themed || (place !== "home" && wallpaper.home === "auto" && chosen !== "auto") ? null : (
          <div>
            <Choice label="Suggested" detail={`${byTheme?.name}, for your theme`} isOn={chosen === "auto"} wallpaper={byTheme} onChoose={() => chooseWallpaper(place, "auto")} />
          </div>
        )}
      </div>
      <h3 id={`${ids}-pictures`}>Wallpapers</h3>
      <div className="fy-wall-grid" role="group" aria-labelledby={`${ids}-pictures`}>
        {own.map((entry) => (
          <div key={entry.id}>
            {choice(entry)}
            <IconButton
              label={`Delete ${entry.name}`}
              icon="trash"
              onClick={() => {
                void removeWallpaper(entry.id).then(
                  () => updateConfig((config) => ({ ...config, wallpaper: without(config.wallpaper, entry.id) })),
                  () => toast("The image could not be deleted."),
                );
              }}
            />
          </div>
        ))}
        {pictures.filter(({ custom }) => !custom).map((entry) => (
          <div key={entry.id}>{choice(entry)}</div>
        ))}
      </div>
      <button type="button" data-slot="button" className="fy-button fy-button-pill" onClick={() => input.current?.click()}>
        <Icon name="upload" size={15} />
        Add an image
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        hidden
        onChange={(event) => {
          void importWallpaper(place, event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
    </div>
  );
}

/** Shows the wallpaper of this place, and opens all of them. */
export function WallpaperButton() {
  const { features } = useConfig();
  const place = usePlace();
  const current = useWallpaperOf(place);
  if (!features.wallpaper || !features.wallpaperSwitcher) return null;
  return (
    <Popover
      className="fy-panel fy-wall-panel"
      trigger={(button) => (
        <button type="button" data-slot="button" className="fy-button fy-button-pill fy-header-pill fy-wall-button" title="Wallpaper" aria-label="Wallpaper" data-icon="image" data-label="Wallpaper" data-fits="icons" {...button}>
          <Thumb wallpaper={current} />
          <Icon name="down" size={10} />
        </button>
      )}
    >
      {() => <WallpaperPicker first={place} title="Wallpaper" />}
    </Popover>
  );
}
