# Foyer

A front page, sidebar, project pages, themes and a canvas of all your threads for the T3 Code desktop app.
Every part has a switch, and every colour comes from the T3 theme you use.

![Foyer's home screen](docs/images/home.jpg)

[Everything it adds](docs/features.md)

## Use it

1. Build it: `node bin/foyer.mjs update`
2. Add its themes: `node bin/foyer.mjs themes install`
3. In T3 Code, save any unsent text, then choose **View → Use Custom Frontend…**
4. Paste `~/.t3/frontends/t3-foyer` and choose **Trust and Use**
5. Open **Customize Foyer → Look** and pick a look

To go back, choose **View → Restore Bundled Frontend**. Your threads and settings stay as they are either way.

A custom frontend runs with the desktop app's permissions, so only trust code you have read.

## Change it

Open **Customize Foyer**, the sliders button at the bottom of the sidebar. It stays there even with every feature off.

- **Features**: a switch for each part, and four starting points
- **Home**: your name, the card layout, and how many days to look back
- **Look**: Foyer's own themes, wallpapers, your own images, dim, blur, glass tone, corners
- **Sidebar items**: links to pages, projects, notes folders or web addresses
- **Projects**: categories, and which project belongs to which
- **Notes**: the folder that Library, Ask my brain and next steps read
- **Data and prompts**: your own numbers, and the text behind Swarm, New brief and Draft a plan
- **Backup**: export, import, reset
- **Health**: what fits this T3 version and what does not

The wallpaper starts on **Automatic**. A theme with its own picture keeps it, and other themes get Harbor. Each photo is shaded just enough for the greeting to read on it.

Settings are saved on this device. To set the defaults for a new device, export your settings and save them as `foyer.config.json` in this folder, then run `update`.

| Shortcut | Does |
| --- | --- |
| ⌘⌥G | Home |
| ⌘⌥O | Open Loops |
| ⌘⌥L | Library |
| ⌘⌥K | Fleet |
| ⌘⌥Y | Live activity |
| ⌘⌥X | Mark a place on a picture, PDF or page |
| ⌘⌥F | Focus mode |
| ⌘⌥, | Customize |

## Themes

`themes install` adds Foyer, Foyer Coast, Foyer Valley and Foyer Orbit to `~/.t3/userdata/themes`, the folder T3 Code reads themes from. It never switches your theme, and it never replaces a file that Foyer did not make. `themes remove` takes them out again.

Foyer also follows every other theme. It measures the theme's colours while it runs, moves text that would be too faint to read, and thins its own tints where they would get in the way.

## Your own numbers

The bars and trends cards show thread activity by default. To show anything else, set **Data and prompts → Metrics file** to a JSON file on this machine. A script or a scheduled agent can keep it fresh.

```json
{
  "bars": {
    "title": "What’s working",
    "subtitle": "Site visitors · 7 days",
    "items": [{ "label": "example.com", "value": 352, "url": "https://example.com" }]
  },
  "trends": {
    "title": "Growth",
    "items": [{ "label": "X", "sub": "@you", "value": 16301, "delta": "131 new", "points": [1, 3, 2] }]
  },
  "insights": ["example.com had its best week"]
}
```

## Your notes

Any folder of Markdown files works. Two parts of its layout matter, and you can rename both in **Notes**.

- `00-inbox` receives new notes. T3 Code only writes inside its projects, so add the notes folder as a project first.
- `20-projects/<project name>/status.md` supplies a project's next step. Foyer reads a `Next:` line, a `Next` heading, or the first open checkbox.

## Keep up with T3 Code

T3 Code updates often, and a custom frontend has to match the installed version. Run `node bin/foyer.mjs update` after an update, or let macOS do it:

```sh
node bin/foyer.mjs auto-update on
```

That adds a launch agent which rebuilds Foyer when the app changes, and checks again every six hours. It builds the last commit, so an edit you are still working on is never published. It does nothing while T3 Code shows another frontend. The window reloads when a new build lands. `auto-update off` removes it.

An update takes about 25 seconds, or 35 when T3 Code changed its packages. T3's own bundler takes 20 of them, and each step prints its time.

To type `foyer update` from any folder, link the tool once: `ln -s "$PWD/bin/foyer.mjs" ~/.local/bin/foyer`

### Why an update should not break it

- **No T3 file is edited.** The build adds Foyer to a clean copy of the release that matches your app, so there is nothing to merge.
- **T3 is touched in 28 named places.** Eight wrap one component each, and twenty read data. All of them are listed in [engine/contract.mjs](engine/contract.mjs).
- **Each place is checked against the new release first.** One that no longer fits is switched off in that build. The rest ships, and **Health** names what is off.
- **A crash stays small.** Each card, page, panel and sidebar part fails alone, and T3's own component comes back where Foyer replaced it.
- **The settings stay reachable.** They live beside T3's layout, and move to another place in the window if a release takes that one away.
- **A bad build is never published.** The build has to start in a headless browser. If it does not, the version you already have stays.

A large T3 redesign can still switch parts off until someone updates the matching file in `src/host` or `src/slots`.

## Commands

| Command | Does |
| --- | --- |
| `update` | Match the installed T3 Code, build, test, publish |
| `check` | Show what fits the installed release |
| `status` | Show versions, what is off, and what T3 is showing |
| `rollback` | Go back to the previous build |
| `themes install` or `remove` | Add Foyer's themes to T3 Code, or take them out |
| `auto-update on` or `off` | Rebuild when T3 Code updates |
| `dev` | Live edits, for working on Foyer |

If Foyer ever stops the app from opening, add `?foyer=off` to the address in a browser, or use **View → Restore Bundled Frontend** in the desktop app.

## Work on it

```text
engine/        the build plugin, the list of connection points, the themes, the smoke test
src/kernel/    the only code in T3's startup bundle
src/host/      the only files that import T3's data, each with a stub
src/slots/     the props Foyer reads, with a type check for each component
src/features/  what you see
src/features/fleet/board/  Fleet's own code, written by the importer below
```

For a new Fleet release, check it out somewhere and run `node engine/import-fleet.mjs <that folder>`. The importer copies the code, moves its colours onto the theme, and applies the edits listed in the script. It stops when an edit no longer matches, so change the script and never the copied files.

Use the folder `~/.t3/frontends/t3-foyer` for everyday work. T3 Code watches it, so `update` shows up in the open window by itself.

`dev` prints a server address for live edits. Point T3 Code at it only while you are editing. When that server stops, the window keeps its last page and can no longer load anything new.

### Tests

None of these open a window or touch `~/.t3/userdata`.

- `npm test` runs the unit tests.
- `node test/resilience.mjs` breaks copies of T3's source in seven ways, and builds Foyer against each.
- `node test/lab/run.mjs <build folder> check themes` starts three throwaway T3 servers with demo projects and a scripted agent that uses no real model, and splits the suites over them.

The suites for `run.mjs`:

- `check` uses every feature in a headless browser.
- `themes` measures text contrast in every built-in theme, in Foyer's own, and in copies of yours. `LAB_FUZZ=14` adds that many themes with random colours, and `LAB_ONLY=activity`, `fleet` or `work` measures that part alone.
- `matrix` takes away each connection point in turn, or makes it crash, and then sends a message. It needs the build below.

```sh
FOYER_TEST_PLUGIN=$PWD/test/lab/faults.mjs FOYER_STATE=/tmp/foyer-faults/state \
  FOYER_TARGET=/tmp/foyer-faults/build node bin/foyer.mjs update
```

`node test/lab/start.mjs <build folder>` keeps one server up, for looking around or running a suite by itself.

`test/lab/desktop.mjs` opens the real desktop app on the demo data. It refuses to run on a Mac, because a second T3 Code window full of invented threads looks like lost history. Use a contained Linux machine for it.

## Credits

The canvas is [Fleet](https://github.com/Lxvi101/t3-grid) 1.6.0 by Levi B, under the [MIT license](src/features/fleet/board/LICENSE). It includes [Rough.js](https://roughjs.com) by Preet Shihn and [perfect-freehand](https://github.com/steveruizok/perfect-freehand) by Stephen Ruiz, both MIT, and the [Shantell Sans](https://shantellsans.com) font under the [Open Font License](src/features/fleet/board/fonts/OFL.txt).

Photos, all from Wikimedia Commons:

- Harbor by [Pierre Rindsig](https://commons.wikimedia.org/wiki/File:Badebro_(Unsplash).jpg), CC0
- Valley by David Marcu, CC0
- Coast by Salvatore Gerace, CC0
- Orbit by NASA Earth Observatory, public domain
- Mist by [James Bloedel](https://commons.wikimedia.org/wiki/File:Misty_Mountains_(Unsplash_zR40wedS1aQ).jpg), CC0

Icons: [Lucide](https://lucide.dev), ISC license. T3 Code has its own license and terms.
