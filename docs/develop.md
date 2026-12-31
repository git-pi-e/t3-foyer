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
src/features/fleet/board/  Fleet's own code, written by the importer below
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

Change [engine/icon-map.mjs](../engine/icon-map.mjs), then run `node engine/make-icons.mjs`. It writes the three icon files, so never edit those by hand.

## A new Fleet release

Check it out somewhere and run `node engine/import-fleet.mjs <that folder>`. The importer copies the code, moves its colours onto the theme, and applies the edits listed in the script. It stops when an edit no longer matches, so change the script and never the copied files.

## Tests

None of these open a window or touch `~/.t3/userdata`.

- `npm test` runs the unit tests.
- `node test/resilience.mjs` breaks copies of T3's source in seven ways, and builds Foyer against each.
- `node test/lab/run.mjs <build folder> check themes` starts throwaway T3 servers with demo projects and a scripted agent that uses no real model, and splits the suites over them.

The suites for `run.mjs`:

- `check` uses every feature in a headless browser. `LAB_ONLY='^a box'` runs only the checks with that in their name.
- `themes` measures text contrast in every built-in theme, in Foyer's own, and in copies of yours. `LAB_FUZZ=14` adds that many themes with random colours, and `LAB_ONLY=activity`, `fleet` or `work` measures that part alone.
- `matrix` takes away each connection point in turn, or makes it crash, and then sends a message. It only means something with the build below.
- `pictures` takes the screenshots for the documentation.

```sh
FOYER_TEST_PLUGIN=$PWD/test/lab/faults.mjs FOYER_STATE=/tmp/foyer-faults/state \
  FOYER_TARGET=/tmp/foyer-faults/build bin/build
```

## Speed

`node test/lab/perf.mjs <build folder> --json run.json` measures Foyer against the same build with Foyer switched off: the start, an idle window, the common actions, memory, and a reply that streams. It takes about four minutes and starts its own lab.

`node test/lab/perf.mjs --compare before.json after.json` lists what changed by more than two runs of one build differ. Measure before a change and after it, and keep the change only if a count fell.

- Counts, such as elements restyled or components drawn, hold to about 1%. Trust these.
- Times on the main thread move by 10 to 30% with whatever else the computer does. Wall-clock times are only a hint.
- A build made with `FOYER_SOURCEMAP=1` names the file and line of the slowest functions. Compare such a build only with another one like it.

`node test/lab/start.mjs <build folder>` keeps one server up, for looking around or running a suite by itself.

`test/lab/desktop.mjs` opens the real desktop app on the demo data. It refuses to run on a Mac, because a second T3 Code window full of invented threads looks like lost history. Use a contained Linux machine for it.
