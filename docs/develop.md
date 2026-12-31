# Work on Foyer

You need a Mac or Linux, about 4 GB of disk and up to 20 minutes for the first build, because it downloads everything T3 Code is built with. People who only use Foyer need none of this.

Clone the repository, edit a file in `src`, then run `bin/build`. It builds Foyer for the T3 Code you have, and publishes it to `~/.t3/frontends/t3-foyer`. T3 Code watches the build folder, so the change shows up in the open window by itself. `bin/build auto-update on` builds your last commit again whenever T3 Code updates, so commit what you want to keep.

`bin/build` gets its own Node and pnpm into `.tools` the first time. The tests below use the Node on your PATH, version 24 or newer.

```text
engine/        the build plugin, the list of connection points, the icons, the themes, the smoke test
src/kernel/    the only code in T3's startup bundle
src/host/      the only files that import T3's data, each with a stub
src/slots/     the props Foyer reads, with a type check for each component
src/features/  what you see
```

`bin/build live` prints a server address for live edits. Point T3 Code at it only while you are editing. When that server stops, the window keeps its last page and can no longer load anything new.

## Why a T3 update should not break it

- **No T3 file is edited.** The build adds Foyer to a clean copy of the release that matches your app, so there is nothing to merge.
- **Every place that touches T3 is listed** in [engine/contract.mjs](../engine/contract.mjs), and checked against the new release first. One that no longer fits is switched off in that build. The rest ships, and **Customize → Health** names what is off.
- **A crash stays small.** Each card, page, panel and sidebar part fails alone, and T3's own component comes back where Foyer replaced it.
- **The settings stay reachable.** They live beside T3's layout, and move to another place in the window if a release takes that one away.
- **A bad build is never published.** The build has to start in a headless browser. If it does not, the version you already have stays. This needs Chrome, Chromium or the headless browser that T3 Code downloads for its previews. Without one, `bin/build` says that it skipped the test, and publishes.

T3's fast type checker comes as a separate package for each kind of computer. If your npm registry does not have it yet, the check runs with plain TypeScript and takes about a minute more.

A large T3 redesign can still switch parts off until someone updates the matching file in `src/host` or `src/slots`.

## Downloads

[builds.yml](../.github/workflows/builds.yml) runs `bin/build package` on GitHub for the newest nightly and the newest stable T3 Code, and puts each archive in a release named after that version. [install.sh](../install.sh) and [install.ps1](../install.ps1) download from there. Both files are the installer and the `t3-foyer` command in one, and each archive brings the newest copy of them.

- `gh workflow run builds.yml` makes the downloads now. Add `-f version=0.1.18` for one certain version.
- `gh variable set BUILDS --body on` makes them by itself: hourly when T3 Code has a new release, and after each push. It is off to begin with, because a private repository pays for its minutes.

T3 Code's [trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) asks for your own logo and icons in a build you share.

## Icons

Change [engine/icon-map.mjs](../engine/icon-map.mjs), then run `node engine/make-icons.mjs`. It writes `src/ui/icons.ts` and `src/kernel/glyphs.ts`, so never edit those by hand.

## The canvas

`src/features/fleet` opens the canvas and gives it T3's data. Everything on it is in `src/features/fleet/canvas`, which loads when someone first opens it.

```text
types.ts, store.ts      the shapes, and the one place that holds what is shown
feed.ts, model.ts       T3's threads become cards
derive.ts, arrange.ts   which cards show, and where
camera.ts, stage.ts     the view, and the only code that writes a place or a size into the page
input.ts, pointer.ts    keys, mouse, wheel and touch, read once for the whole canvas
cards/, chrome/         cards, links and frames, then the header, menus and bars
tiles/, sheets/         terminals, notes and other panels, then machines, projects and limits
ink/                    the drawings, with a store of their own
```

Four rules keep it fast with thousands of cards:

- React draws what a card says and never where it is. Give an element `ref={stage.bind(id)}` and no position of its own.
- Whatever changes in every frame stays out of the store. That is the view and a running drag.
- What follows from a change is worked out in `derive.ts`, before anything is drawn. No effect works out one field from another.
- A rule in the stylesheets must not depend on `data-moving` for each card, because all of them would be styled anew at the start and end of a move.

Boards are saved in `localStorage` under `fleet.canvas.v1` and drawings in IndexedDB as `fleet.drawing`. People keep notes in there, so `saved.ts` and `ink/records.ts` pass on what they do not know. Never rename a field.

## Tests

None of these open a window or touch `~/.t3/userdata`.

- `npm test` runs the unit tests.
- `node test/resilience.mjs` changes a copy of T3's source the way a later release might. It builds Foyer for that copy, and sends a message in the result.
- `node test/lab/run.mjs <build folder> check themes` starts throwaway T3 servers with demo projects and a scripted agent that uses no real model, and splits the suites over them.

The suites for `run.mjs`:

- `check` uses every feature in a headless browser. `LAB_ONLY='^a box'` runs only the checks with that in their name.
- `themes` measures text contrast in every built-in theme, in Foyer's own, and in copies of yours. `LAB_ONLY=activity`, `fleet` or `work` measures that part alone.
- `pictures` takes the screenshots for the documentation.

## Speed

`node test/lab/perf.mjs <build folder> --json run.json` measures Foyer against the same build with Foyer switched off: the start, an idle window, the common actions, memory, and a reply that streams. It takes about four minutes and starts its own lab.

`node test/lab/perf.mjs --compare before.json after.json` lists what changed by more than two runs of one build differ. Measure before a change and after it, and keep the change only if a count fell.

- Counts, such as elements restyled or components drawn, hold to about 1%. Trust these.
- Times on the main thread move by 10 to 30% with whatever else the computer does. Wall-clock times are only a hint.
- To find where a count comes from, start a lab with a build made with `FOYER_SOURCEMAP=1`, and record the page in Chrome's Performance panel. It then names the file and line.

`node test/lab/start.mjs <build folder>` keeps one server up, for looking around or running a suite by itself.
