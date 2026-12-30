# Make Foyer yours

Open **Customize Foyer**, the sliders button at the bottom of the sidebar. It stays there even with every feature off.

| Tab | What you change there |
| --- | --- |
| Features | A switch for each part, and four starting points |
| Home | Your name, the card layout, and how many days to look back |
| Look | Foyer's own themes, wallpapers, your own images, dim, blur, glass tone, corners |
| Sidebar items | Links to pages, projects, notes folders or web addresses |
| Projects | Categories, their order, and which project belongs to which. The sidebar can do all of this too |
| Notes | The folder that Library, Ask my brain and next steps read |
| Data and prompts | Your own numbers, and the text behind Swarm, New brief and Draft a plan |
| Backup | Export, import, reset. Decisions you saved from messages have a file of their own |
| Health | What fits this T3 version and what does not |

The settings are saved on this device. To set the defaults for a new device, export them, save the file as `~/.foyer/foyer.config.json`, and run `foyer update`.

## Themes and wallpaper

`foyer themes install` adds Foyer, Foyer Coast, Foyer Valley and Foyer Orbit to `~/.t3/userdata/themes`, the folder T3 Code reads themes from. It never switches your theme, and it never replaces a file that Foyer did not make. `foyer themes remove` takes them out again.

Foyer follows every other theme as well. It measures the theme's colours while it runs, moves text that would be too faint to read, and thins its own tints where they would get in the way.

**Look → Wallpaper** has a choice of its own for Home, for Foyer's pages and for your chats. Home starts on **Automatic**: a theme with its own picture keeps it, each of Foyer's themes gets the wallpaper it was drawn for, and every other theme gets Harbor. Pages start on **Same as Home**, and chats on **None**. Each photo is shaded just enough for the greeting to read on it, and in a chat the theme's own background covers most of it.

## Icons

T3 Code and Foyer both use [Phosphor](https://phosphoricons.com). **Features → One set of icons** gives T3 back the ones it ships. An icon that is new in a T3 release keeps T3's own drawing until it is added to [engine/icon-map.mjs](../engine/icon-map.mjs). So do the icons you pick for a project yourself.

## Your own numbers

The bars and trends cards show thread activity to begin with. To show anything else, set **Data and prompts → Metrics file** to a JSON file on this machine. A script or a scheduled agent can keep it fresh.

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
- `20-projects/<project-name>/status.md` supplies a project's next step. Write the name in lower case with a dash for each space or sign, so Gallery Guide becomes `gallery-guide`. Foyer reads a `Next:` line, a `Next` heading, or the first open checkbox.
