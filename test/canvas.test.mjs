import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

// The app's imports leave out the file extension, which only its bundler fills in.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      /^\\.{1,2}\\//.test(name) && !/\\.\\w+$/.test(name) ? next(name + ".ts", context) : next(name, context);
  `)}`,
);
const canvas = "../src/features/fleet/canvas";
const { readBoard, writeBoard } = await import(`${canvas}/saved.ts`);
const { bareId, cardId, partsOf, projectId } = await import(`${canvas}/ids.ts`);
const { around, Grid, toBoard, zoomed } = await import(`${canvas}/geometry.ts`);
const { readRecord, readStyle } = await import(`${canvas}/ink/records.ts`);
const { readModel } = await import(`${canvas}/model.ts`);
const { createSlots, derive } = await import(`${canvas}/derive.ts`);
const { arrange } = await import(`${canvas}/arrange.ts`);
const { EMPTY_STATE } = await import(`${canvas}/store.ts`);
const { ageOf, lineOf, modelName } = await import(`${canvas}/cards/text.ts`);
const { noMachine, placesOf } = await import(`${canvas}/chrome/sessions.ts`);

const NOW = 1_800_000_000_000;
const CARD = '["env-1","thread-1"]';
const PROJECT = '["env-1","project-1"]';
const box = { x: 10, y: 20, w: 304, h: 184 };
const shell = { id: "s", type: "shell", x: 1, y: 2, w: 580, h: 360, env: "env-1", cwd: "/work", label: "Mac", threadId: "fleet-shell-1", terminalId: "fleet" };

/** One of everything that a board can hold. */
const FULL = {
  layout: 2,
  projects: true,
  pins: { [CARD]: true },
  positions: { [CARD]: { ...box, free: true } },
  grouped: { [CARD]: { ...box, frame: PROJECT } },
  frames: { [PROJECT]: { x: 5, y: 6, free: true } },
  collapsed: { [PROJECT]: {}, '["env-1","project-2"]': { x: 1, y: 2 } },
  hubs: { "env-1": { x: 0, y: 0 } },
  groupedHubs: { "env-1": { x: 3, y: 4 } },
  tiles: {
    n: { id: "n", type: "note", x: 1, y: 2, w: 300, h: 232, text: "Ferry", tasks: [{ text: "Call", done: false }], photos: ["data:image/webp;base64,AA"] },
    o: { id: "o", type: "note", owner: CARD, text: "Only in its panel" },
    p: { id: "p", type: "preview", x: 1, y: 2, w: 510, h: 370, url: "http://localhost:3000/" },
    s: { ...shell, owner: CARD, floating: true, last: { x: 7, y: 8 } },
    g: { id: "g", type: "git", x: 1, y: 2, w: 350, h: 244, owner: CARD, floating: true, colour: "later" },
  },
  previews: { [CARD]: "http://localhost:5173/" },
  pending: { '["env-1","draft"]': { at: { x: 1, y: 2 }, t: NOW - 1_000 } },
  seen: { [CARD]: NOW },
  hidden: { '["env-1","gone"]': true },
  view: { x: 1, y: 2, z: 0.8 },
  projectView: { x: 3, y: 4, z: 1 },
  shelfHidden: true,
  shellTheme: "dark",
  recentPreviews: [{ url: "http://localhost:3000/", env: "local", at: NOW }],
  cleaner: { ask: true },
  later: { from: "a newer version" },
};
const again = (board) => JSON.parse(writeBoard(readBoard(JSON.stringify(board), NOW)));

test("a saved board comes back as it was, with what this version does not know", () => {
  const written = again(FULL);
  assert.deepEqual({ ...written, tiles: null }, { ...FULL, tiles: null });
  for (const [id, tile] of Object.entries(FULL.tiles)) {
    for (const [name, value] of Object.entries(tile)) assert.deepEqual(written.tiles[id][name], value, `${id}.${name}`);
  }
  assert.deepEqual(again(written), written, "Saving twice changes it");
});

test("an empty board and a missing one are the same, and broken text is not a board", () => {
  assert.deepEqual(readBoard("{}", NOW), readBoard(null, NOW));
  assert.equal(readBoard("{", NOW), null);
  assert.equal(readBoard("[]", NOW), null);
});

test("what cannot be read stays saved and is counted", () => {
  const odd = {
    layout: 2,
    positions: { [CARD]: { x: "far" }, ok: box },
    tiles: {
      a: { id: "a", type: "hologram", x: 0, y: 0, w: 9, h: 9 },
      b: { id: "other", type: "note", ...box },
      c: { id: "c", type: "terminal", owner: CARD, floating: true, ...box },
      d: { ...shell, id: "d", owner: CARD },
      e: { ...shell, id: "e", terminalId: 4 },
    },
  };
  const board = readBoard(JSON.stringify(odd), NOW);
  // The fourth is a panel from before panels could float, and those go.
  assert.equal(Object.keys(board.kept.entries.tiles).length, 4);
  assert.deepEqual(Object.keys(board.positions), ["ok"]);
  const { d: _old, ...rest } = odd.tiles;
  const written = JSON.parse(writeBoard(board));
  assert.deepEqual(written.tiles, rest);
  assert.deepEqual(written.positions, odd.positions);
});

test("boards from older versions lose only what they always lost", () => {
  const { grouped, frames, projectView, ...rest } = again({ ...FULL, layout: 1 });
  assert.deepEqual([grouped, frames, projectView], [{}, {}, null]);
  assert.deepEqual(rest.pins, FULL.pins);
  const old = { tiles: { p: { id: "p", type: "preview", owner: CARD, ...box, url: "http://localhost:1/" } } };
  assert.equal(readBoard(JSON.stringify(old), NOW).previews[CARD], "http://localhost:1/");
  assert.deepEqual(again(old).tiles, {});
});

test("drafts end after a week, and one without a place is no fault", () => {
  const pending = { old: { at: null, t: NOW - 8 * 86_400_000 }, fresh: { at: null, t: NOW } };
  assert.deepEqual(readBoard(JSON.stringify({ pending }), NOW).pending, { fresh: { at: null, t: NOW } });
});

test("a panel that is only open now and an empty note of a card are not saved", () => {
  const board = readBoard("{}", NOW);
  const note = { type: "note", ...box, text: " ", tasks: [], photos: [] };
  const tiles = {
    a: { id: "a", type: "git", owner: CARD, ...box },
    b: { id: "b", type: "browser", owner: CARD, floating: true, ...box },
    c: { ...note, id: "c", owner: CARD },
    d: { ...note, id: "d" },
  };
  assert.deepEqual(Object.keys(JSON.parse(writeBoard({ ...board, tiles })).tiles), ["d"]);
});

test("ids keep the text that drawings and saved boards use", () => {
  const ref = { environmentId: "env-1", threadId: "thread-1" };
  assert.equal(cardId(ref), CARD);
  assert.equal(bareId(ref, "node-1"), '["env-1",["thread-1","node-1"]]');
  assert.equal(projectId("env-1", "project-1"), PROJECT);
  assert.deepEqual(partsOf(PROJECT), ["env-1", "project-1"]);
  assert.equal(partsOf("env-1"), null);
  assert.equal(partsOf("[1]"), null);
});

test("a zoom keeps the point under the pointer, and a grid finds only what is near", () => {
  const view = { x: 40, y: -20, z: 0.7 };
  const at = { x: 300, y: 200 };
  const [before, after] = [toBoard(view, at), toBoard(zoomed(view, 1.5, at), at)];
  assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9);
  const grid = new Grid();
  for (let index = 0; index < 1_000; index += 1) grid.set(index, { x: index * 400, y: 0, w: 304, h: 184 });
  assert.deepEqual([...grid.near({ x: 0, y: 0, w: 304, h: 184 }, 100)].sort(), [0, 1]);
  grid.delete(1);
  assert.deepEqual(grid.near({ x: 400, y: 0, w: 10, h: 10 }), []);
  assert.deepEqual(around([box, { x: -5, y: 0, w: 1, h: 1 }]), { x: -5, y: 0, w: 319, h: 204 });
  assert.equal(around([]), null);
});

/** A made-up board, for the tests of what shows and where. */
const THREAD = {
  environmentId: "mac",
  projectId: "p1",
  archivedAt: null,
  deletedAt: null,
  updatedAt: new Date(NOW - 60_000).toISOString(),
  settledAt: null,
  settledOverride: null,
  lastVisitedAt: new Date(NOW - 50_000).toISOString(),
  worktreePath: null,
  branch: "main",
  providerInstanceId: "claude",
  modelSelection: { instanceId: "claude", model: "claude-opus-4-1-20250805" },
  lineage: { parentThreadId: null, relationshipToParent: null },
  handoff: null,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  latestRun: { runId: "r1", status: "completed", requestedAt: null, startedAt: null, completedAt: new Date(NOW - 60_000).toISOString() },
  source: {},
  word: "ready",
};
const RUNNING = { word: "working", latestRun: { ...THREAD.latestRun, status: "running", completedAt: null, startedAt: new Date(NOW - 9_000).toISOString() } };
const childOf = (parentThreadId) => ({ lineage: { parentThreadId, relationshipToParent: "subagent" } });
const idOf = (id, machine = "mac") => JSON.stringify([machine, id]);

const sourcesOf = (threads, more = {}) => ({
  machines: ["mac", "linux"].map((id) => ({ environmentId: id, environmentLabel: id === "mac" ? "My MacBook" : "Server", connectionState: "connected", isEnabled: true })),
  projects: ["p1", "p2"].map((id) => ({ environmentId: "mac", id, title: id, workspaceRoot: `/work/${id}` })),
  threads: threads.map((thread, index) => ({ ...THREAD, id: `t${index}`, title: `Thread ${index}`, ...thread })),
  details: new Map(),
  servers: new Map(),
  previews: {},
  devices: new Set(),
  seen: {},
  status: ({ word }) => word,
  settles: true,
  now: NOW,
  ...more,
});

function boardOf(threads, change = {}, saved = {}) {
  const model = readModel(sourcesOf(threads), EMPTY_STATE.model);
  const around = { slots: createSlots(), hasChats: () => true, onFault: (error) => assert.fail(error) };
  const start = { ...EMPTY_STATE, open: true, model, saved: { ...EMPTY_STATE.saved, ...saved }, ...change };
  const state = derive(start, EMPTY_STATE, around);
  return { state, next: (more) => derive({ ...state, ...more }, state, around) };
}
const shownIn = ({ model }) => [...model.shown].map((id) => JSON.parse(id)[1]).sort();
const overlaps = (boxes) => boxes.some((a, index) => boxes.slice(index + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));

test("states, news and questions follow T3, and an unchanged card keeps its object", () => {
  const threads = [
    RUNNING,
    { word: "action", ...RUNNING, word: "action" },
    { latestRun: { ...THREAD.latestRun, status: "failed" }, lastVisitedAt: null, word: "failed" },
    { latestRun: { ...THREAD.latestRun, completedAt: new Date(NOW).toISOString() } },
    { lastVisitedAt: null },
    { latestRun: { ...THREAD.latestRun, status: "interrupted", completedAt: new Date(NOW).toISOString() } },
  ];
  const model = readModel(sourcesOf(threads), EMPTY_STATE.model);
  const cards = [...model.cards.values()];
  assert.deepEqual(cards.map(({ state }) => state), ["Running", "Input", "Failed", "Done", "Done", "Stopped"]);
  assert.deepEqual(cards.map(({ news }) => news), [null, null, "bad", "good", null, null]);
  assert.deepEqual(cards.map(({ ask }) => ask !== null), [false, true, false, false, false, false]);
  assert.equal(readModel(sourcesOf(threads), model), model);
  const later = readModel(sourcesOf([{ ...threads[0], title: "Another" }, ...threads.slice(1)]), model);
  assert.notEqual(later.cards.get(idOf("t0")), cards[0]);
  assert.equal(later.cards.get(idOf("t1")), cards[1]);
  assert.equal(readModel(sourcesOf(threads, { seen: { [idOf("t3")]: NOW } }), model).cards.get(idOf("t3")).news, null);
});

test("a card keeps its last words while its machine is offline and after it is back", () => {
  const details = new Map([[idOf("t0"), { projection: { ...detailOf({ type: "assistant_message", text: "All done" }).projection, thread: {}, providerThreads: [], providerTurns: [], subagents: [] } }]]);
  const online = sourcesOf([{}]);
  const offline = { ...online, machines: online.machines.map((machine) => ({ ...machine, connectionState: "offline" })) };
  let model = readModel({ ...online, details }, EMPTY_STATE.model);
  for (const [sources, state] of [[online, "Done"], [offline, "Offline"], [online, "Done"]]) {
    model = readModel(sources, model);
    const card = model.cards.get(idOf("t0"));
    assert.deepEqual([card.state, card.line], [state, "All done"]);
  }
});

test("a filter for a machine that is gone and a list with no question left end by themselves", () => {
  const { state, next } = boardOf([{ ...RUNNING, hasPendingApprovals: true }]);
  const open = next({ machine: "mac", ui: { ...state.ui, asks: true } });
  assert.deepEqual([open.machine, open.ui.asks], ["mac", true]);
  const model = readModel(sourcesOf([RUNNING]), state.model);
  assert.equal(next({ model, ui: { ...state.ui, asks: true } }).ui.asks, false);
  assert.equal(next({ machine: "sold" }).machine, null);
});

test("something new starts on the machine in the filter, and else on one that can be chosen", () => {
  const sources = sourcesOf([]);
  const machines = sources.machines.map((machine) => ({ ...machine, connectionState: machine.environmentId === "mac" ? "connected" : "offline" }));
  const model = readModel({ ...sources, machines }, EMPTY_STATE.model);
  const canvasWith = (machine) => ({ store: { get: () => ({ model, machine }) } });
  const rows = (machine) => placesOf(canvasWith(machine), { label: "No project" }, () => {}).map((row) => row.label ?? row);
  assert.deepEqual([noMachine(canvasWith(null)), noMachine(canvasWith("mac"))], [false, false]);
  assert.equal(noMachine(canvasWith("linux")), "This machine is offline.");
  assert.deepEqual(rows(null), ["My MacBook", "Server"]);
  assert.deepEqual(rows("mac"), ["p1", "p2", "line", "No project"]);
  assert.deepEqual(rows("linux"), ["No project"]);
});

test("two threads that name each other as parent end the loop", () => {
  const model = readModel(sourcesOf([childOf("t1"), childOf("t0")]), EMPTY_STATE.model);
  assert.equal([...model.cards.values()].filter(({ parent }) => parent !== null).length, 1);
});

test("Home, Live and 7 days show their threads, and Live moves nothing", () => {
  const old = { settledAt: "2020-01-01", updatedAt: "2020-01-01" };
  const threads = [RUNNING, {}, { settledAt: "2026-01-01", updatedAt: new Date().toISOString() }, old, { ...old, id: "pinned" }, { ...RUNNING, ...childOf("t3") }, { id: "off" }];
  const saved = { pins: { [idOf("pinned")]: true }, hidden: { [idOf("off")]: true } };
  const { state, next } = boardOf(threads, {}, saved);
  // The parent of a subagent comes along, and says that it is only there for that.
  assert.deepEqual(shownIn(state), ["pinned", "t0", "t1", "t3", "t5"]);
  assert.equal(state.model.cards.get(idOf("t3")).dim, true);
  assert.deepEqual(state.model.shelf, [idOf("off")]);
  const live = next({ scope: "live" });
  assert.deepEqual(shownIn(live), ["t0", "t3", "t5"]);
  assert.deepEqual(live.layout.boxes.get(idOf("t5")), state.layout.boxes.get(idOf("t5")));
  assert.equal(live.layout.boxes.has(idOf("t1")), false);
  assert.ok(shownIn(next({ scope: "week" })).includes("t2"));
  assert.equal(next({ ui: { ...state.ui } }).layout, state.layout, "A change of what is open lays the board out again");
});

test("a changed state moves no card, and one placed by hand stays while others make room", () => {
  const threads = Array.from({ length: 9 }, () => ({}));
  const { state, next } = boardOf(threads);
  const changed = next({ model: readModel(sourcesOf([...threads.slice(0, 8), RUNNING]), state.model) });
  assert.deepEqual([...changed.layout.boxes], [...state.layout.boxes]);
  assert.equal(overlaps([...state.layout.boxes.values()]), false);
  const [first, second] = state.model.shown;
  const at = { ...state.layout.boxes.get(second), x: state.layout.boxes.get(first).x + 40, y: 200 };
  const moved = next({ saved: { ...state.saved, positions: { [first]: at } } });
  assert.deepEqual(moved.layout.boxes.get(first), at);
  assert.equal(overlaps([...moved.layout.boxes.values()]), false);
});

test("project frames wrap their cards, fold, and take their tiles along", () => {
  const threads = [{}, {}, {}, { projectId: "p2" }, { projectId: "none" }];
  const frame = idOf("p1");
  const note = { id: "n", type: "note", text: "", tasks: [], photos: [], w: 300, h: 232 };
  const saved = {
    projects: true,
    grouped: { [idOf("t0")]: { x: 900, y: 100, w: 304, h: 184, frame } },
    tiles: { n: { ...note, frame, x: 0, y: 900 }, o: { ...note, id: "o", owner: idOf("t3"), floating: true, x: 400, y: 0 } },
  };
  const { state, next } = boardOf(threads, {}, saved);
  const { boxes, frames, links } = state.layout;
  const box = boxes.get(frame);
  for (const id of [idOf("t0"), idOf("t1"), idOf("t2"), "n"]) {
    const inner = boxes.get(id);
    assert.ok(inner.x >= box.x && inner.y >= box.y && inner.x + inner.w <= box.x + box.w && inner.y + inner.h <= box.y + box.h, id);
  }
  assert.equal(boxes.get(idOf("t0")).x, frames.get(frame).origin.x + 900);
  assert.equal(boxes.get("o").x, boxes.get(idOf("t3")).x + 400);
  assert.equal(overlaps([box, boxes.get(idOf("p2")), boxes.get("mac")]), false);
  assert.ok(links.some(({ from, to }) => from === "mac" && to === frame));
  const folded = next({ saved: { ...state.saved, collapsed: { [frame]: { x: box.x, y: box.y } } } }).layout;
  assert.deepEqual([folded.boxes.has(idOf("t1")), folded.boxes.has("n"), folded.boxes.get(frame).h], [false, false, 54]);
});

test("an arrangement of 2,000 cards takes a few milliseconds", () => {
  const { state } = boardOf(Array.from({ length: 2_000 }, (_, index) => (index % 5 === 4 ? { ...RUNNING, ...childOf(`t${index - 1}`) } : {})));
  const id = state.model.shown[7];
  const times = [];
  for (let index = 0; index < 12; index += 1) {
    const saved = { ...state.saved, positions: { [id]: { ...state.layout.boxes.get(id), x: index * 50, y: 400 } } };
    const start = performance.now();
    arrange({ model: state.model, saved }, { rank: () => 0 });
    times.push(performance.now() - start);
  }
  const middle = times.sort((a, b) => a - b)[6];
  assert.ok(middle < 40, `${middle.toFixed(1)} ms`);
});

test("a model's name loses its vendor, its family and its date", () => {
  assert.equal(modelName("claude-opus-4-1-20250805"), "opus 4.1");
  assert.equal(modelName("anthropic/claude-3-5-sonnet-20241022"), "3.5 sonnet");
  assert.equal(modelName("gpt-5.1-codex"), "gpt 5.1 codex");
  assert.equal(modelName("gpt-4-32k"), "gpt 4 32k");
  assert.equal(modelName("default"), "default");
});

test("an age is whole and never negative", () => {
  assert.deepEqual([-5, 0, 59_999, 60_000, 3_600_000, 90_000_000].map((passed) => ageOf(0, passed)), ["0s", "0s", "59s", "1m", "1h", "1d"]);
});

const talking = (change = {}) => ({ branch: "main", runningSubagentCount: 0, source: { lastError: null, latestVisibleMessage: null }, ...change });
const detailOf = (...items) => ({ projection: { visibleTurnItems: items.map((item) => ({ item })) } });

test("a card says what its thread does, then its error, its last words, its branch", () => {
  assert.equal(lineOf(talking(), detailOf({ type: "command_execution" }), "Running"), "Running a command");
  assert.equal(lineOf(talking(), detailOf({ type: "file_change", fileName: "src/a/calendar.tsx" }), "Running"), "Editing calendar.tsx");
  assert.equal(lineOf(talking(), detailOf({ type: "dynamic_tool", toolName: "read_page" }), "Running"), "read page");
  assert.equal(lineOf(talking({ source: { lastError: "It\nbroke" } }), null, "Failed"), "It broke");
  const words = detailOf({ type: "assistant_message", text: "## Done\n\n**All** of `it`, see [the page](index.html).\n\n![A picture](a.png)" }, { type: "command_execution" });
  assert.equal(lineOf(talking(), words, "Done"), "Done All of it, see the page.");
  assert.equal(lineOf(talking(), null, "Done"), "Branch main");
  assert.equal(lineOf(talking({ branch: null, runningSubagentCount: 1 }), null, "Waiting"), "1 subagent running");
});

test("a long text on a card ends with an ellipsis at 200 characters", () => {
  const line = lineOf(talking({ source: { latestVisibleMessage: { text: "word ".repeat(500) } } }), null, "Done");
  assert.ok(line.length <= 200 && line.endsWith("…"));
});

test("old drawings get the fields they lack, and unreadable ones give null", () => {
  const pen = readRecord({ id: "a", kind: "pen", order: 1, x: 99, y: 99, w: 1, h: 1, points: [{ x: 0, y: 0 }, { x: "?" }, { x: 5, y: 9 }], kept: 1 });
  assert.deepEqual([pen.x, pen.y, pen.w, pen.h, pen.points.length], [0, 0, 5, 9, 2]);
  assert.deepEqual([pen.stroke, pen.size, pen.opacity, pen.color, pen.kept], ["rough", 3, 1, "#1d1d1d", 1]);
  const rect = readRecord({ id: "b", kind: "rect", order: 1.5, x: 0, y: 0, w: 9, h: 9, fill: "cross-hatch" });
  assert.deepEqual([rect.stroke, rect.corners, rect.fill, rect.family, rect.align], ["clean", "sharp", "cross-hatch", "draw", "center"]);
  const arrow = readRecord({ id: "c", kind: "arrow", order: 2, a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, end: CARD });
  assert.deepEqual([arrow.start, arrow.end, arrow.route, arrow.endHead, arrow.bends], [null, CARD, "sharp", "arrow", []]);
  for (const kind of ["triangle", "diamond", "hexagon", "star", "note", "ellipse"]) {
    assert.ok(readRecord({ id: "d", kind, order: 1, x: 0, y: 0, w: 1, h: 1 }), kind);
  }
  for (const bad of [
    { id: "e", kind: "pen", order: 1, points: [] },
    { id: "f", kind: "cloud", order: 1, x: 0, y: 0, w: 1, h: 1 },
    { id: "g", kind: "text", order: 1, x: 0, y: 0, w: 1, h: 1, text: "Hi", font: 0 },
    { id: "h", kind: "image", order: 1, x: 0, y: 0, w: 1, h: 1 },
    { id: "i", kind: "rect", order: 1, x: 0, y: 0, w: -1, h: 1 },
    { id: "j", kind: "line", order: 1, a: { x: 0, y: 0 }, b: { x: 0 } },
    { kind: "rect", order: 1, x: 0, y: 0, w: 1, h: 1 },
  ]) {
    assert.equal(readRecord(bad), null, bad.kind);
  }
});

test("a saved style counts only where its type fits", () => {
  assert.equal(readStyle("nonsense").color, "#1d1d1d");
  const style = readStyle(JSON.stringify({ color: "#e03131", size: "big", font: 44 }));
  assert.deepEqual([style.color, style.size, style.font], ["#e03131", 3.5, 44]);
});
