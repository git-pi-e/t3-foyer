// Every kind of tile, in the order of a card's buttons.
import type { FleetApi } from "../../api";
import { isEmptyNote } from "../saved";
import type { Card, TileKind, TileType } from "../types";
import { DeviceBody } from "./Device";
import { GitBody } from "./Git";
import { NoteBody } from "./Note";
import { PreviewBody } from "./Preview";
import { BrowserBody } from "./Screen";
import { TerminalBody } from "./Terminal";

const terminal = ({ online, folder, bare }: Card, api: FleetApi) => {
  if (bare) return false;
  if (!api.terminal || !api.loadTerminal) return "Terminals are off. Customize Foyer turns them on.";
  if (!online) return "This machine is offline.";
  return folder === null ? "T3 Code does not say which folder this thread is in." : true;
};

/** A tile only ever reaches the body of its own kind, which the checker cannot see through a list. */
const body = (Body: unknown) => Body as TileKind["Body"];

export const TILE_KINDS: Readonly<Record<TileType, TileKind>> = {
  git: {
    type: "git",
    label: "Git changes",
    icon: "branch",
    pop: { w: 390, h: 320 },
    on: (card) => !card.bare,
    Body: body(GitBody),
  },
  preview: {
    type: "preview",
    label: "Web preview",
    icon: "globe",
    pop: { w: 600, h: 440 },
    on: (card) => !card.bare,
    Body: body(PreviewBody),
  },
  browser: {
    type: "browser",
    label: "Browser",
    icon: "page",
    pop: { w: 620, h: 440 },
    on: (card) => card.hasBrowser,
    Body: body(BrowserBody),
  },
  device: {
    type: "device",
    label: "Device",
    icon: "device",
    pop: { w: 330, h: 600 },
    on: (card) => card.hasDevice,
    Body: body(DeviceBody),
  },
  note: {
    type: "note",
    label: "Note",
    icon: "note",
    pop: { w: 340, h: 330 },
    on: () => true,
    asks: (tile) => tile.owner === undefined && !isEmptyNote(tile) && "Delete it?",
    Body: body(NoteBody),
  },
  shell: {
    type: "shell",
    label: "Terminal here",
    icon: "terminal",
    pop: null,
    on: terminal,
    asks: () => "Stop this shell?",
    Body: body(TerminalBody),
  },
};

export const KINDS: ReadonlyArray<TileKind> = Object.values(TILE_KINDS);
