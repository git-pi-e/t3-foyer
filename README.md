# Foyer

A front page, sidebar and project pages for the T3 Code desktop app.
Every part has a switch, and every colour comes from the T3 theme you use.

[What it does, compared with the video it started from](docs/features.md)

## Use it

1. Build it: `node bin/foyer.mjs update`
2. In T3 Code, save any unsent text, then choose **View → Use Custom Frontend…**
3. Paste `~/.t3/frontends/t3-foyer` and choose **Trust and Use**

To go back, choose **View → Restore Bundled Frontend**.

A custom frontend runs with the desktop app's permissions, so only trust code you have read.

## Change it

Open **Customize Foyer**, the sliders button at the bottom of the sidebar. It stays there even with every feature off.

- **Features**: a switch for each part, and four presets
- **Home**: your name, the card layout, and how many days to look back
- **Wallpaper and glass**: your own images, dim, blur, glass tone, corners
- **Sidebar items**: links to pages, projects, notes folders or web addresses
- **Projects**: categories, and which project belongs to which
- **Notes**: the folder that Library, Ask my brain and next steps read
- **Data and prompts**: your own numbers, and the text behind Swarm, New brief and Draft a plan
- **Backup**: export, import, reset
- **Health**: what fits this T3 version and what does not

The wallpaper starts on **Automatic**. A theme with its own picture keeps it, and other themes get the Valley photo.

Settings are saved on this device. To set the defaults for a new device, export your settings and save them as `foyer.config.json` in this folder, then run `update`.

| Shortcut | Does |
| --- | --- |
| ⌘⌥G | Home |
| ⌘⌥O | Open Loops |
| ⌘⌥L | Library |
| ⌘⌥F | Focus mode |
| ⌘⌥, | Customize |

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

That adds a launch agent which rebuilds Foyer when the app changes, and checks again every six hours. It does nothing while T3 Code shows another frontend. The window reloads when a new build lands. `auto-update off` removes it.

### Why an update should not break it

- **No T3 file is edited.** The build adds Foyer to a clean copy of the release that matches your app, so there is nothing to merge.
- **T3 is touched in 17 named places.** Seven wrap one component each, and ten read data. All of them are listed in [engine/contract.mjs](engine/contract.mjs).
- **Each place is checked against the new release first.** One that no longer fits is switched off in that build. The rest ships, and **Health** names what is off.
- **A crash stays small.** Each card, page and panel fails alone, and T3's own component comes back where Foyer replaced it.
- **A bad build is never published.** The build has to start in a headless browser. If it does not, the version you already have stays.

A large T3 redesign can still switch parts off until someone updates the matching file in `src/host` or `src/slots`. `test/resilience.mjs` breaks a copy of T3 in seven ways to prove the behaviour above.

## Commands

| Command | Does |
| --- | --- |
| `update` | Match the installed T3 Code, build, test, publish |
| `check` | Show what fits the installed release |
| `status` | Show versions, what is off, and what T3 is showing |
| `rollback` | Go back to the previous build |
| `auto-update on` or `off` | Rebuild when T3 Code updates |
| `dev` | Live edits. Paste the printed address into **Use Custom Frontend…** |

If Foyer ever stops the app from opening, add `?foyer=off` to the address in a browser, or use **View → Restore Bundled Frontend** in the desktop app.

## Work on it

```text
engine/        the build plugin, the list of connection points, the smoke test
src/kernel/    the only code in T3's startup bundle
src/host/      the only files that import T3's data, each with a stub
src/slots/     the props Foyer reads, with a type check for each component
src/features/  what you see
```

- `npm test` runs the unit tests.
- `node test/lab/start.mjs <build folder>` starts a throwaway T3 server with demo projects and a scripted agent. It uses no real model and stays out of `~/.t3/userdata`.
- `node test/lab/check.mjs` drives every feature in a real browser against that server.
- `node test/lab/themes.mjs` measures text contrast in every built-in theme, and in copies of your own themes, against each wallpaper.

## Credits

Photos: Valley by David Marcu (CC0), Coast by Salvatore Gerace (CC0), and Orbit by NASA Earth Observatory (public domain), all from Wikimedia Commons. Icons: [Lucide](https://lucide.dev), ISC license. T3 Code has its own license and terms.
