# Foyer

A front page, sidebar, project panels, themes and a canvas of all your threads for the T3 Code desktop app. Every part has a switch, and every colour comes from the T3 theme you use.

![Foyer's home screen](docs/images/home.jpg)

## Install it

Pick one. Both take about 4 minutes the first time, and 3 of those are a download.

### Your agent does it

Paste this into any T3 Code thread:

```text
Install Foyer for me: git@github.com:git-pi-e/t3.pi-frontend.git

Follow "For agents" in its README. Tell me in a few lines what it does
before you run anything. When it is done, give me the path it printed
and the clicks that are left.
```

### You do it

You need:

- a Mac with the T3 Code app
- Git, pnpm and Node 26
- access to this repository, with an SSH key on your GitHub account
- Google Chrome, if you want each build started once before it replaces the last one

1. Get it and build it:

   ```sh
   git clone git@github.com:git-pi-e/t3.pi-frontend.git
   cd t3.pi-frontend
   node bin/foyer.mjs update
   node bin/foyer.mjs themes install
   ```

2. In T3 Code, send or save any unsent text. Then choose **View → Use Custom Frontend…**
3. Paste `~/.t3/frontends/t3-foyer` and choose **Trust and Use**.
4. Open **Customize Foyer → Look** and pick a look.

**Read the code before you trust it.** A custom frontend runs with the desktop app's permissions: it can read your conversations and run commands.

## Every other job, both ways

| Job | Say to your agent | Do it yourself |
| --- | --- | --- |
| Go back to plain T3 Code | (only you can) | **View → Restore Bundled Frontend** |
| Match a T3 Code update, 1 to 2 minutes | "Update Foyer" | `node bin/foyer.mjs update` |
| Let macOS do that | "Turn on Foyer's auto-update" | `node bin/foyer.mjs auto-update on` |
| Undo a build | "Roll Foyer back" | `node bin/foyer.mjs rollback` |
| Switch a part on or off | (only you can) | **Customize Foyer → Features** |

Your threads and T3 settings stay as they are in all of these.

Auto-update builds the last commit and reloads the window when T3 Code updates. It leaves out a build you rolled back from.

## For agents

Run everything from the root of this repository.

| Step | Command | It worked when |
| --- | --- | --- |
| 1. Look | `node bin/foyer.mjs status` | It names the installed T3 Code version |
| 2. Build and publish | `node bin/foyer.mjs update` | It ends with `Published to` and a path |
| 3. Add the themes | `node bin/foyer.mjs themes install` | It lists four themes |
| 4. Hand over | Give the person the path, and steps 2 to 4 of [You do it](#you-do-it) | They see the new sidebar |

Rules:

- `update` reloads the person's window if Foyer is already on. Tell them first, because unsent text can be lost.
- Never open a second T3 Code window, and never write to `~/.t3/userdata`. The only exception is `themes install`.
- Do not switch the frontend, the theme or a setting for them.
- If `update` says some connection points do not fit, it still published. Report which ones, and point to **Customize Foyer → Health**.
- If it stops with an error, the old build is still in place. Report the last ten lines and stop.

To change the code, read [docs/develop.md](docs/develop.md) first.

## What you get

- **Home**: a greeting, an inbox of everything that waits for you, and where you left off
- **Project panels** in each thread: decisions, scheduled tasks, guides, artifacts and live file activity
- **Ways to answer**: a note on a question card, a box on a picture, keep or undo in a document
- **Fleet**: every thread on one canvas, across all your machines
- **Four themes**, and one set of icons for all of T3 Code

[See every part](docs/features.md)

| Shortcut | Does |
| --- | --- |
| ⌘⌥J | Next thread that waits for you |
| ⌘⌥G, ⌘⌥O, ⌘⌥L, ⌘⌥K | Home, Open Loops, Library, Fleet |
| ⌘⌥Y | Live activity |
| ⌘⌥X | Mark a place on a picture, PDF or page |
| ⌘⌥F and ⌘⌥, | Focus mode, and Customize |

## When something looks wrong

| You see | Do this |
| --- | --- |
| A blank or stuck window | **View → Restore Bundled Frontend** |
| A part is missing after a T3 update | **Customize Foyer → Health** names it. Then run `node bin/foyer.mjs update` |
| The new build looks worse | `node bin/foyer.mjs rollback` |
| T3 Code runs in a browser and will not open | Add `?foyer=off` to the address. Foyer then stays off on that device until you add `?foyer=on` |

## Read more

- [Every part, with pictures](docs/features.md)
- [Settings, themes, your own numbers and notes](docs/customize.md)
- [Work on Foyer, and why updates should not break it](docs/develop.md)

## Credits

**Where it started.** A [video by @emilylai](https://x.com/emilylai/status/2135516570046874090) on X, showing their own version of T3 Code. The front page, the sidebar and the project pages follow what it shows.

**Code in here**

- The canvas is [Fleet](https://github.com/Lxvi101/t3-grid) 1.6.0 by Levi B, under the [MIT license](src/features/fleet/board/LICENSE).
- Fleet includes [Rough.js](https://roughjs.com) by Preet Shihn and [perfect-freehand](https://github.com/steveruizok/perfect-freehand) by Stephen Ruiz, both MIT, and the [Shantell Sans](https://shantellsans.com) font under the [Open Font License](src/features/fleet/board/fonts/OFL.txt).
- The icons are [Phosphor](https://phosphoricons.com), MIT. Fleet's drawing tools also keep a set from [Lucide](https://lucide.dev), ISC.
- The rules behind live activity come from [Traceleaf](https://github.com/git-pi-e/traceleaf), a private project by the same author.

**Ideas from other T3 Code projects**

- [Better T3](https://github.com/paolo-auletta/better-t3) by paolo-auletta: a comment on a region of a picture
- [Agent Office](https://github.com/regisBafutwabo/agent-office) by regisBafutwabo: a warning when two agents edit one file
- [T3Pode](https://github.com/kyrkewood/t3pode) by kyrkewood: finding questions written as plain text
- [T3 Thread Tree](https://github.com/lakardion/t3-thread-tree) by lakardion: going from one waiting thread to the next
- [Captains](https://github.com/SoulSniper-V2/captains) by [@be_arsh](https://x.com/be_arsh): install steps for a person and for an agent side by side

**Photos**, all from Wikimedia Commons

- Harbor by [Pierre Rindsig](https://commons.wikimedia.org/wiki/File:Badebro_(Unsplash).jpg), CC0
- Valley by David Marcu, CC0
- Coast by Salvatore Gerace, CC0
- Orbit by NASA Earth Observatory, public domain
- Mist by [James Bloedel](https://commons.wikimedia.org/wiki/File:Misty_Mountains_(Unsplash_zR40wedS1aQ).jpg), CC0

And [T3 Code](https://github.com/pingdotgg/t3code) itself, by Theo, Julius Marminge and everyone at T3 Tools, who made [custom frontends](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) possible. It has its own license and terms. Foyer is not affiliated with T3 Tools.
