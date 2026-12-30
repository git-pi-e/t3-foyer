# Foyer

A front page, sidebar, project panels, themes and a canvas of all your threads for the T3 Code desktop app. Every part has a switch, and every colour comes from the T3 theme you use.

[![A short loop of Foyer: the inbox on Home, an answer to an agent's question, and a swipe between groups of projects](docs/film/foyer-preview.webp)](docs/film/foyer.mp4)

[Watch the film with sound](docs/film/foyer.mp4), 50 seconds in one take.

## Install it

Pick a column. Both take 5 to 20 minutes the first time, depending on your connection. Most of that is downloads, and later updates take 1 to 2 minutes. It needs about 4 GB of disk.

You need a Mac with the T3 Code app and Git. Everything else comes along and stays in `~/.foyer`. With Google Chrome, each build is started once before it replaces the last one.

<table>
<tr>
<th width="50%">You do it</th>
<th width="50%">Your agent does it</th>
</tr>
<tr>
<td valign="top">

**1. Run this in Terminal**

```sh
curl -fsSL https://raw.githubusercontent.com/git-pi-e/t3.pi-frontend/main/install.sh | bash
```

</td>
<td valign="top">

**1. Paste this into any T3 Code thread**

```text
Install Foyer for me:
https://github.com/git-pi-e/t3.pi-frontend

Follow "For agents" in its README. Tell me
in a few lines what it does before you run
anything. When it is done, give me the path
it printed and the clicks that are left.
```

</td>
</tr>
<tr>
<td valign="top">

**2. Wait for "Foyer is ready"**

It builds Foyer for your T3 Code, adds the themes, and copies the path for step 4.

</td>
<td valign="top">

**2. Read its summary and say go**

It does the same, and gives you the path for step 4.

</td>
</tr>
<tr>
<td colspan="2">

**The rest is yours either way.** An agent cannot click these for you.

3. Send or save any unsent text in T3 Code. Then choose **View → Use Custom Frontend…**
4. Paste `~/.t3/frontends/t3-foyer` and choose **Trust and Use**.
5. Open **Customize Foyer → Look** and pick a look.

</td>
</tr>
</table>

**Read the code before you trust it.** A custom frontend runs with the desktop app's permissions: it can read your conversations and run commands.

## Every other job, both ways

| Job | You do it | Your agent does it when you say |
| --- | --- | --- |
| Get the newest Foyer and match a T3 Code update, 1 to 2 minutes | `foyer update` | "Update Foyer" |
| Let macOS match each T3 Code update | `foyer auto-update on` | "Turn on Foyer's auto-update" |
| Undo a build | `foyer rollback` | "Roll Foyer back" |
| Go back to plain T3 Code | **View → Restore Bundled Frontend** | Only you can |
| Switch a part on or off | **Customize Foyer → Features** | Only you can |
| Take it all out | Restore the bundled frontend, then `foyer uninstall` | "Uninstall Foyer" |

Your threads and T3 settings stay as they are in all of these.

Auto-update rebuilds the Foyer you have when T3 Code updates, and reloads the window. New versions of Foyer only come with `foyer update`. It leaves out a build you rolled back from.

If Terminal does not know `foyer`, use `~/.local/bin/foyer`.

## For agents

Read [install.sh](install.sh) before you run it. It is short, and it says at the top what it writes and where.

| Step | Command | It worked when |
| --- | --- | --- |
| 1. Install | `curl -fsSL https://raw.githubusercontent.com/git-pi-e/t3.pi-frontend/main/install.sh \| bash` | It ends with `Foyer is ready` |
| 2. Look | `~/.local/bin/foyer status` | `Foyer built for` and `T3 Code installed` name the same version |
| 3. Hand over | Give the person the path, and steps 3 to 5 of [Install it](#install-it) | They see the new sidebar |

For later jobs, `~/.local/bin/foyer` lists every command.

Rules:

- `foyer update` reloads the person's window if Foyer is already on. Tell them first, because unsent text can be lost.
- Never open a second T3 Code window, and never write to `~/.t3/userdata` yourself. Foyer only adds its four theme files there.
- Do not switch the frontend, the theme or a setting for them.
- If `foyer update` says some connection points do not fit, it still published. Report which ones, and point to **Customize Foyer → Health**.
- If it stops with an error, the old build is still in place. Report the last ten lines and stop.

To change the code, read [docs/develop.md](docs/develop.md) first.

## What you get

- **Home**: a greeting, an inbox of everything that waits for you, and where you left off
- **Project panels** in each thread: decisions, scheduled tasks, guides, artifacts and live file activity
- **Ways to answer**: a note on a question card, a box on a picture, keep or undo in a document
- **Fleet**: every thread on one canvas, across all your machines
- **Categories**: groups of projects that you swipe between in the sidebar, like workspaces

[See every part](docs/features.md)

## Themes

Four themes come along, each with a light and a dark side and a wallpaper of its own. Pick one under **Customize Foyer → Look**. Foyer follows every other T3 theme as well.

| Theme | Light | Dark |
| --- | --- | --- |
| **Foyer**<br>Pastel dawn, deep evening<br>Wallpaper: Harbor | ![Foyer, light](docs/images/theme-foyer-light.jpg) | ![Foyer, dark](docs/images/theme-foyer-dark.jpg) |
| **Foyer Coast**<br>Sea glass and sand<br>Wallpaper: Coast | ![Foyer Coast, light](docs/images/theme-foyer-coast-light.jpg) | ![Foyer Coast, dark](docs/images/theme-foyer-coast-dark.jpg) |
| **Foyer Valley**<br>Moss, straw and late sun<br>Wallpaper: Valley | ![Foyer Valley, light](docs/images/theme-foyer-valley-light.jpg) | ![Foyer Valley, dark](docs/images/theme-foyer-valley-dark.jpg) |
| **Foyer Orbit**<br>Ice blue, near black<br>Wallpaper: Orbit | ![Foyer Orbit, light](docs/images/theme-foyer-orbit-light.jpg) | ![Foyer Orbit, dark](docs/images/theme-foyer-orbit-dark.jpg) |

Home, Foyer's pages and your chats can each have another wallpaper, or an image of your own. The round picture in the header opens the list.

| Shortcut | Does |
| --- | --- |
| ⌘⌥J | Next thread that waits for you |
| ⌘⌥G, ⌘⌥O, ⌘⌥L, ⌘⌥K | Home, Open Loops, Library, Fleet |
| ⌘⌥[ and ⌘⌥], or two fingers sideways on the sidebar | The category before or after this one |
| ⌘⌥Y | Live activity |
| ⌘⌥X | Mark a place on a picture, PDF or page |
| ⌘⌥F and ⌘⌥, | Focus mode, and Customize |

## When something looks wrong

| You see | Do this |
| --- | --- |
| A blank or stuck window | **View → Restore Bundled Frontend** |
| A part is missing after a T3 update | **Customize Foyer → Health** names it. Then run `foyer update` |
| The new build looks worse | `foyer rollback` |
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

**Film.** Recorded from demo data. The type is [Inter](https://rsms.me/inter/) by The Inter Project Authors, under the Open Font License, and the music was made for it.

And [T3 Code](https://github.com/pingdotgg/t3code) itself, by Theo, Julius Marminge and everyone at T3 Tools, who made [custom frontends](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) possible. It has its own license and terms. Foyer is not affiliated with T3 Tools.
