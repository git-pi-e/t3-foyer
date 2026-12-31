// Every shape that more than one part of the canvas uses, and what each part offers the others.
import type { ComponentType } from "react";

import type { ThreadRef } from "../../../host/fleetTypes";
import type { FleetApi } from "../api";
import type { quickView } from "../quick-view";

/** Units are board units. One is one CSS pixel at 100% zoom, x grows to the right and y down. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface Box extends Point, Size {}

/** Where the board's origin is on screen, in pixels, and the zoom. */
export interface View extends Point {
  readonly z: number;
}

/** A place on screen, in pixels. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The name of anything on the board. Drawings point at these and they are saved, so their text never changes.
 * ids.ts makes and reads them.
 */
export type ItemId = string;

export type Scope = "home" | "live" | "week";
export type Theme = "light" | "dark";

export type State =
  | "Running"
  | "Waiting"
  | "Limited"
  | "Message"
  | "Input"
  | "Approval"
  | "Failed"
  | "Done"
  | "Stopped"
  | "Idle"
  | "Offline";

/** One of the four colours that tell machines and projects apart. The stylesheet knows them as `data-hue`. */
export type Hue = 1 | 2 | 3 | 4;

// What the canvas knows about T3, made ready to show.

export interface Card {
  readonly id: ItemId;
  readonly ref: ThreadRef;
  /** A subagent that has no thread of its own opens its parent, and has no news, panels or menu entries that need a thread. */
  readonly bare: boolean;
  readonly parent: ItemId | null;
  readonly machine: string;
  readonly machineName: string;
  readonly project: ItemId | null;
  readonly projectName: string;
  readonly title: string;
  readonly state: State;
  /** Why it waits for the person, or null when it does not. */
  readonly ask: string | null;
  readonly news: "good" | "bad" | null;
  /** Only here to show where another card belongs. */
  readonly dim: boolean;
  /** What is going on, in one short text. */
  readonly line: string;
  readonly model: string;
  /** Where the age counts from, in milliseconds. */
  readonly since: number | null;
  /** The last change in T3, in milliseconds. */
  readonly updated: number;
  /** When its last run ended, in milliseconds. */
  readonly finished: number | null;
  /** T3 lists this thread by itself, so it is no subagent, side chat or step of a workflow. */
  readonly listed: boolean;
  /** Neither settled nor snoozed. */
  readonly open: boolean;
  readonly context: { readonly used: number; readonly most: number } | null;
  readonly branch: string | null;
  /** The folder its agent works in, or null when T3 does not say. */
  readonly folder: string | null;
  readonly inWorktree: boolean;
  readonly online: boolean;
  readonly canSettle: boolean;
  readonly hasBrowser: boolean;
  readonly hasDevice: boolean;
}

export interface Machine {
  readonly id: string;
  readonly name: string;
  readonly online: boolean;
  readonly laptop: boolean;
  readonly hue: Hue;
  /** Cards on the canvas, without those that are only context. */
  readonly count: number;
  readonly running: number;
  /** `darwin`, `linux` or `windows`, or an empty text until the machine has said so. */
  readonly os: string;
}

export interface Project {
  readonly id: ItemId;
  readonly machine: string;
  readonly projectId: string;
  readonly name: string;
  readonly folder: string;
  readonly hue: Hue;
  readonly scratch: boolean;
}

export interface Model {
  readonly machines: ReadonlyMap<string, Machine>;
  readonly projects: ReadonlyMap<ItemId, Project>;
  /** Every thread that T3 lists and that is not archived. An unchanged card keeps its object, so React can skip it. */
  readonly cards: ReadonlyMap<ItemId, Card>;
  /** Those on the canvas now, in the order they first appeared. */
  readonly shown: ReadonlyArray<ItemId>;
  /** Those that have a place. In Live that is all of Home, so that nothing moves while the rest is away. */
  readonly placed: ReadonlyArray<ItemId>;
  /** Open threads that are not on the canvas, for the shelf. */
  readonly shelf: ReadonlyArray<ItemId>;
  readonly asks: ReadonlyArray<ItemId>;
  readonly news: ReadonlyArray<ItemId>;
  readonly running: number;
}

// What the board looks like once everything has its place.

export interface Link {
  readonly id: string;
  readonly from: ItemId;
  readonly to: ItemId;
  readonly hue: Hue;
  readonly live: boolean;
  /** Parent and child are on different machines. */
  readonly far: boolean;
  /** For the `d` of an SVG path. */
  readonly path: string;
}

export interface Frame {
  readonly id: ItemId;
  /** What the cards in it count from. It is not the corner of the drawn box. */
  readonly origin: Point;
  readonly folded: boolean;
  readonly count: number;
}

export interface Layout {
  /** Cards, machines, project frames and tiles, by the same ids as everywhere. Always absolute. */
  readonly boxes: ReadonlyMap<ItemId, Box>;
  readonly frames: ReadonlyMap<ItemId, Frame>;
  readonly links: ReadonlyArray<Link>;
  readonly bounds: Box | null;
}

// What is saved. saved.ts reads and writes it.

export interface Place extends Box {
  /** Dropped at a chosen spot, so it takes no slot among the automatic ones. */
  readonly free?: true;
}

export interface GroupedPlace extends Place {
  /** x and y count from the origin of this frame. Null means that they are absolute. */
  readonly frame: ItemId | null;
}

interface TileBase extends Box {
  readonly id: ItemId;
  /** The card it belongs to. */
  readonly owner?: ItemId;
  /** With an owner: on the board beside its card, and x and y count from the card's corner. Without it, a panel that only opens from the card. */
  readonly floating?: true;
  /** The project frame it is in, and x and y count from its origin. */
  readonly frame?: ItemId;
  /** Where it was last on the board, for when its card or frame is not there. */
  readonly last?: Point;
}

export interface Task {
  readonly text: string;
  readonly done: boolean;
}

export interface NoteTile extends TileBase {
  readonly type: "note";
  readonly text: string;
  readonly tasks: ReadonlyArray<Task>;
  /** Each a `data:image/webp;base64,` address. One that is anything else is kept and not shown. */
  readonly photos: ReadonlyArray<string>;
}

export interface PreviewTile extends TileBase {
  readonly type: "preview";
  /** Only without an owner. A card's address is in `previews`. */
  readonly url?: string;
}

export interface ShellTile extends TileBase {
  readonly type: "shell";
  readonly env: string;
  readonly cwd: string;
  readonly label: string;
  readonly threadId: string;
  readonly terminalId: string;
}

export interface GitTile extends TileBase {
  readonly type: "git";
  readonly owner: ItemId;
}

/** Never saved, so that nothing starts to watch a screen by itself. */
export interface ScreenTile extends TileBase {
  readonly type: "browser" | "device";
  readonly owner: ItemId;
}

export type Tile = NoteTile | PreviewTile | ShellTile | GitTile | ScreenTile;
export type TileType = Tile["type"];

type Table<T> = Readonly<Record<string, T>>;

export interface SavedBoard {
  readonly projects: boolean;
  readonly pins: Table<true>;
  readonly positions: Table<Place>;
  readonly grouped: Table<GroupedPlace>;
  readonly frames: Table<Point & { readonly free?: true }>;
  /** Folded projects. A point is where the title bar was, and null leaves it to the layout. */
  readonly collapsed: Table<Point | null>;
  readonly hubs: Table<Point>;
  readonly groupedHubs: Table<Point>;
  readonly tiles: Table<Tile>;
  readonly previews: Table<string>;
  /** New sessions that wait for their first message. A null point leaves the place to the layout. */
  readonly pending: Table<{ readonly at: Point | null; readonly t: number }>;
  readonly seen: Table<number>;
  readonly hidden: Table<true>;
  readonly view: View | null;
  readonly projectView: View | null;
  readonly shelfHidden: boolean;
  /** Null follows the app. */
  readonly shellTheme: Theme | null;
  readonly recentPreviews: ReadonlyArray<{ readonly url: string; readonly env: string; readonly at: number }>;
  /** What this version cannot read. It is written back as it was. */
  readonly kept: {
    readonly fields: Table<unknown>;
    readonly entries: Table<Table<unknown>>;
  };
}

// What is open and pressed. None of it is saved.

export type SheetPlace =
  | { readonly kind: "machines"; readonly machine: string | null }
  | { readonly kind: "project"; readonly project: ItemId }
  | { readonly kind: "usage" };

export interface MenuItem {
  readonly label: string;
  /** One of the names in src/ui/icons.ts. */
  readonly icon?: string;
  readonly hint?: string;
  readonly checked?: boolean;
  /** A text says why in the row's tooltip. */
  readonly disabled?: boolean | string;
  readonly run?: () => void;
  readonly items?: () => ReadonlyArray<MenuEntry>;
}

/** A line between two groups is written as "line". */
export type MenuEntry = MenuItem | "line";

export interface MenuState {
  /** In screen pixels. */
  readonly at: Point;
  readonly entries: ReadonlyArray<MenuEntry>;
}

export interface MenuTarget {
  readonly kind: "canvas" | "card" | "machine" | "project";
  /** Empty for the canvas. */
  readonly id: ItemId;
  /** Where the click was, on the board. */
  readonly at: Point;
}

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly action?: { readonly label: string; readonly run: () => void };
}

export interface Ui {
  readonly menu: MenuState | null;
  readonly sheet: SheetPlace | null;
  /** The list of threads that wait for an answer. */
  readonly asks: boolean;
  /** The tile that is open beside its card. */
  readonly pop: ItemId | null;
  /** The tile that fills most of the window. */
  readonly big: ItemId | null;
  /** The card or draft in the quick view. */
  readonly peek: ItemId | null;
  readonly drawing: boolean;
  /** Cards and tiles. Drawings keep their own, see Ink. */
  readonly selected: ReadonlySet<ItemId>;
  /** Lit for a moment, so that the eye finds them. */
  readonly flash: ReadonlySet<ItemId>;
  /** Cards on their way out. They keep their place until they are gone. */
  readonly leaving: ReadonlyMap<ItemId, "read" | "settle" | "hide">;
  readonly notice: Notice | null;
}

export interface BoardState {
  readonly open: boolean;
  readonly theme: Theme;
  /** Goes up with every change of the theme's colours, also when light stays light. What is painted then has to be painted again. */
  readonly look: number;
  readonly scope: Scope;
  /** Only this machine, or null for all. */
  readonly machine: string | null;
  readonly saved: SavedBoard;
  readonly model: Model;
  readonly layout: Layout;
  readonly ui: Ui;
  /** The cards that exist as elements, or null while all of them do. */
  readonly near: ReadonlySet<ItemId> | null;
  /** From 160 cards in view until fewer than 110 are. A card is then only its state and its title. */
  readonly tiny: boolean;
  /** Cards large enough for a chat. */
  readonly chats: ReadonlySet<ItemId>;
  /** Why the board could not be laid out. What was there before stays. */
  readonly fault: string | null;
}

// What each part offers the others. install.tsx puts them together in one Canvas.
// The parts call each other only after that, so nobody reads a neighbour while it is being made.

export interface Store {
  readonly get: () => BoardState;
  readonly set: (change: Partial<BoardState>) => void;
  readonly ui: (change: Partial<Ui>) => void;
  /** Changes what is saved, and writes it at once or, with `later`, after the last of several quick changes. */
  readonly save: (change: Partial<SavedBoard> | ((saved: SavedBoard) => Partial<SavedBoard>), when?: "now" | "later") => void;
  /** Writes what still waits. False when the browser has no room. */
  readonly flush: () => boolean;
  readonly subscribe: (listener: (next: BoardState, previous: BoardState) => void) => () => void;
}

export interface Camera {
  readonly view: () => View;
  /** The size of the window, in pixels. */
  readonly size: () => Size;
  /** Whether a gesture or a glide goes on. */
  readonly moving: () => boolean;
  /** From now on the view is the person's, as after a drag of a card. Until then the canvas keeps everything in it by itself. */
  readonly hold: () => void;
  /** Saves the view now, without waiting for it to rest. */
  readonly save: () => void;
  readonly toBoard: (screen: Point) => Point;
  readonly toScreen: (box: Box) => ScreenBox;
  /** What the window shows of the board. */
  readonly seen: () => Box;
  readonly pan: (dx: number, dy: number) => void;
  /** Keeps the board point under this screen point where it is. */
  readonly zoom: (factor: number, at?: Point) => void;
  readonly glide: (view: View) => void;
  /** Starts a visit with a look. */
  readonly begin: () => void;
  /** Shows the view that was saved for what is on the board, or all of it. */
  readonly look: () => void;
  /** `open` is the first look at a board and stays large enough to read. */
  readonly fit: (how: "open" | "all") => void;
  /** Fits again after a change, unless the person has the view. */
  readonly refit: () => void;
  readonly actual: () => void;
  /** Moves as little as it takes to bring a box into view. */
  readonly reveal: (box: Box) => void;
  /** Called in the frame in which the view changed, before the browser paints. */
  readonly onMove: (listener: () => void) => () => void;
  /** Called once the view has been still for 150 ms. */
  readonly onRest: (listener: () => void) => () => void;
}

/** The only code that writes a place into the page. React never knows where anything is, so moving renders nothing. */
export interface Stage {
  /** The `ref` of an element that has a box in the layout, or of a link's path. The same id always gives the same function. */
  readonly bind: (id: ItemId) => (element: Element | null) => void;
  /** Keeps an element of a fixed size in pixels beside an item while the view moves. Returns the end of it. */
  readonly anchor: (element: HTMLElement, id: ItemId, size: Size) => () => void;
  /** Shows a layout. `preview` is for a drag, which shows many before it saves one, and names what is in hand. */
  readonly show: (layout: Layout, how?: "still" | "glide" | "preview", held?: ReadonlySet<ItemId>) => void;
  /** Takes the SVG for the links that move with a drag. */
  readonly over: (element: SVGSVGElement | null) => void;
  /** The box on the board that is on screen now, also in the middle of a drag. */
  readonly boxOf: (id: ItemId) => Box | null;
  readonly screenOf: (id: ItemId) => ScreenBox | null;
  /** The smallest card, tile, machine or frame within `reach` board units of a point. */
  readonly at: (point: Point, reach?: number) => ItemId | null;
  /** Cards and tiles that touch a box. */
  readonly within: (box: Box) => ReadonlyArray<ItemId>;
  /** Called in the frame in which something moved, before the browser paints. */
  readonly onShow: (listener: () => void) => () => void;
}

/** Moving things that are selected together. Nothing is saved before `drop`. */
export interface Move {
  /** The whole way since the start, in board units. */
  readonly by: (dx: number, dy: number) => void;
  readonly drop: () => void;
  readonly cancel: () => void;
}

export interface Actions {
  readonly open: () => void;
  readonly close: () => void;
  readonly setScope: (scope: Scope) => void;
  readonly setMachine: (machine: string | null) => void;
  readonly setGrouped: (grouped: boolean) => void;
  /** One notice at a time. It goes after 5.5 seconds, or after 9 with an action. */
  readonly notify: (text: string, action?: Notice["action"]) => void;
  readonly flash: (ids: Iterable<ItemId>) => void;
  readonly markRead: (id: ItemId) => void;
  /** The quick view is closed. A card that only stayed for it goes. */
  readonly leavePeek: () => void;
  readonly pin: (id: ItemId) => void;
  /** Also gives up the card's own place. */
  readonly unpin: (id: ItemId) => void;
  readonly settle: (id: ItemId) => void;
  readonly hide: (id: ItemId) => void;
  /** Puts a card on the canvas and pins it. The point is its upper left corner, and null leaves the place to the layout. */
  readonly place: (id: ItemId, at: Point | null) => void;
  readonly fold: (project: ItemId, folded: boolean) => void;
  /** Whether a person has moved or resized this one in the present view. */
  readonly isPlaced: (id: ItemId) => boolean;
  readonly reset: (id: ItemId) => void;
  readonly tidy: () => void;
  readonly select: (ids: ReadonlySet<ItemId>) => void;
  readonly move: (ids: ReadonlySet<ItemId>, drawings: ReadonlySet<string>) => Move;
  /** Sizes one card or tile. `by` takes how much wider and higher. */
  readonly resize: (id: ItemId) => Move;
  /** Lays the board out again after a fault. */
  readonly retry: () => void;
  /** Takes the keyboard, so that no key reaches T3. */
  readonly focus: () => void;
}

export interface StartPlace {
  readonly machine: string;
  /** T3's own id of the project, or null for the machine's scratch project. */
  readonly projectId: string | null;
}

export interface Sessions {
  /** Opens a draft in the quick view. Without a place it takes the project used last. `at` is where its card goes. */
  readonly start: (place: StartPlace | null, at: Point | null) => Promise<string | null>;
  /** Machines, then projects, for a submenu. */
  readonly places: (choose: (place: StartPlace) => void, only?: string) => ReadonlyArray<MenuEntry>;
  /** New session or an existing thread, for "To agent". `make` is only called once one is chosen. */
  readonly recipients: (make: () => Promise<Blob | null>, at: () => Point | null) => ReadonlyArray<MenuEntry>;
}

export interface Menus {
  readonly open: (at: Point, entries: ReadonlyArray<MenuEntry>) => void;
  /** The entries for a place on the board. */
  readonly openFor: (target: MenuTarget, at: Point) => void;
  readonly close: () => void;
}

/** What a new tile needs besides its place. */
export type NewTile =
  | { readonly type: "note" | "preview" }
  | { readonly type: "shell"; readonly env: string; readonly cwd: string; readonly label: string };

export interface Tiles {
  /** Opens a panel beside its card, or closes it. One that is pinned already is shown instead, and a terminal is always a new one. */
  readonly toggle: (card: Card, type: TileType) => void;
  readonly isOpen: (state: BoardState, card: ItemId, type: TileType) => boolean;
  /** Puts a tile on the board at a point, or beside its owner, moved until all of it is in view. */
  readonly add: (tile: NewTile, place: { readonly at?: Point; readonly owner?: ItemId; readonly frame?: ItemId }) => ItemId;
  /** Leaves the open panel on the board at the same spot and size on screen. */
  readonly pin: (id: ItemId) => void;
  readonly grow: (id: ItemId | null) => void;
  /** Removes it. A card's own note only leaves the board. */
  readonly close: (id: ItemId) => void;
  readonly change: (id: ItemId, change: Partial<Omit<NoteTile, "id" | "type">> | Partial<Omit<PreviewTile, "id" | "type">>, when?: "now" | "later") => void;
}

/** The drawings, as the rest of the canvas sees them. Everything is in board units. */
export interface Ink {
  readonly start: () => void;
  readonly stop: () => void;
  /** One step back: a stroke, a menu, a selection, a tool. Drawing ends when there is none. */
  readonly escape: () => void;
  /** True when it took the key. Only asked while drawing. */
  readonly key: (event: KeyboardEvent) => boolean;
  readonly bounds: () => Box | null;
  readonly isEmpty: () => boolean;
  readonly unreadable: () => number;
  /** The unlocked drawing under a point, for a drag that starts outside drawing mode. */
  readonly at: (point: Point) => string | null;
  readonly within: (box: Box) => ReadonlySet<string>;
  readonly selected: () => ReadonlySet<string>;
  readonly select: (ids: ReadonlySet<string>) => void;
  /** Its own part of a move that also has cards in it. Arrows between them stay attached. */
  readonly move: (ids: ReadonlySet<string>) => Move;
  readonly entriesAt: (point: Point) => ReadonlyArray<MenuEntry> | null;
  readonly addPictures: (files: ReadonlyArray<File>, at: Point | null) => void;
  /** Loads the drawings when the canvas opens, and stops all work when it closes. */
  readonly open: () => void;
  readonly close: () => void;
  /** Called when the drawings, their selection or their loading changed. */
  readonly onChange: (listener: () => void) => () => void;
}

export interface Canvas {
  /** Keep this object. Its members change with Foyer's switches, so read each one when it is used. */
  readonly api: FleetApi;
  readonly dialog: HTMLDialogElement;
  readonly store: Store;
  readonly camera: Camera;
  readonly stage: Stage;
  readonly actions: Actions;
  readonly peek: ReturnType<typeof quickView>;
  readonly sessions: Sessions;
  readonly menus: Menus;
  readonly tiles: Tiles;
  readonly ink: Ink;
}

export interface TileProps<T extends Tile = Tile> {
  readonly tile: T;
  /** Its card, or null for a tile that stands alone or whose thread is gone. */
  readonly card: Card | null;
  /** False while it is out of view, so that a stream or terminal can rest. */
  readonly seen: boolean;
}

/** One kind of tile. tiles/registry.ts lists them, and cards, menus and frames read that list. */
export interface TileKind {
  readonly type: TileType;
  readonly label: string;
  readonly icon: string;
  /** Beside its card, in pixels. Null for a kind that opens on the board right away. */
  readonly pop: Size | null;
  /** Whether a card has a button and a menu entry for it. A text is why it cannot be used now. */
  readonly on: (card: Card, api: FleetApi) => boolean | string;
  /** The question before it closes, when something would be lost. */
  readonly asks?: (tile: Tile) => string | false;
  readonly Body: ComponentType<TileProps>;
}
