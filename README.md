<div align="center">

<img src="docs/images/logo.svg" width="104" alt="">

# Foyer

**One calm home for all your coding agents.**

A [custom frontend](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) for the [T3 Code](https://t3.codes) desktop app.<br>Every part has a switch, and every colour comes from your theme.

[![Install with one command](https://img.shields.io/badge/install-one_command-1f6f73?style=flat-square)](#install) [![Needs a Mac](https://img.shields.io/badge/needs-a_Mac-1c4b66?style=flat-square&logo=apple&logoColor=white)](#install) [![Follows any T3 theme](https://img.shields.io/badge/follows-any_T3_theme-ff6a3d?style=flat-square)](#themes)

[Install](#install) · [Every feature](docs/features.md) · [Themes](#themes) · [Settings](docs/customize.md) · [Develop](docs/develop.md)

[![Foyer in use: an answer to an agent's question, and a swipe between groups of projects. Click for the whole film with sound](docs/film/foyer-preview.webp)](docs/film/foyer.mp4)

</div>

## Install

It takes 5 to 20 minutes, nearly all of it downloads, and 4 GB of disk. You need a Mac with T3 Code and Git.

<table>
<tr>
<th width="50%">You do it</th>
<th width="50%">Your agent does it</th>
</tr>
<tr>
<td valign="top">

**1. Run this in Terminal**

```sh
curl -fsSL \
  https://github.com/git-pi-e/t3-foyer/raw/main/install.sh \
  | bash
```

</td>
<td valign="top">

**1. Paste this into a T3 Code thread**

```text
Install Foyer for me:
https://github.com/git-pi-e/t3-foyer
Follow its AGENTS.md.
```

</td>
</tr>
</table>

2. When you see `Foyer is ready`, send or save any unsent text. Then choose **View → Use Custom Frontend…** in T3 Code.
3. Paste `~/.t3/frontends/t3-foyer` and choose **Trust and Use**.

> [!IMPORTANT]
> A custom frontend can read your conversations and run commands. Read the code before you trust it.

## What you get

- **[Home](docs/features.md#home)** puts what waits for you first, and then where you left off.
- **[Project lists](docs/features.md#header)** in each thread hold its decisions, guides, scheduled tasks and artifacts.
- **[Live activity](docs/features.md#live-activity)** lights up each file as your agent reads, edits or creates it.
- **[Answers and reviews](docs/features.md#answers-and-reviews)** let you draw on a picture to say what should change, and undo one edit at a time.
- **[Fleet](docs/features.md#fleet)** shows every thread on one canvas, across all your machines.
- **[Categories](docs/features.md#sidebar)** group your projects. Two fingers sideways on the sidebar go to the next one.

<details>
<summary><b>Keyboard shortcuts</b></summary>
<br>

| Keys | Go to |
| --- | --- |
| ⌘⌥J | The next thread that waits for you |
| ⌘⌥G, ⌘⌥O, ⌘⌥L, ⌘⌥K | Home, Open Loops, Library, Fleet |
| ⌘⌥[ and ⌘⌥] | The category before or after |
| ⌘⌥Y | Live activity |
| ⌘⌥X | Mark a place on a picture, PDF or page |
| ⌘⌥F | Focus mode |
| ⌘⌥, | Customize |

</details>

## Themes

Pick one under **Customize Foyer → Look**. Each brings its own [wallpaper](docs/customize.md#themes-and-wallpaper).

| | Light | Dark |
| --- | --- | --- |
| **Foyer**<br>Pastel dawn, deep evening | ![Foyer, light](docs/images/theme-foyer-light.jpg) | ![Foyer, dark](docs/images/theme-foyer-dark.jpg) |
| **Coast**<br>Sea glass and sand | ![Foyer Coast, light](docs/images/theme-foyer-coast-light.jpg) | ![Foyer Coast, dark](docs/images/theme-foyer-coast-dark.jpg) |
| **Valley**<br>Moss, straw and late sun | ![Foyer Valley, light](docs/images/theme-foyer-valley-light.jpg) | ![Foyer Valley, dark](docs/images/theme-foyer-valley-dark.jpg) |
| **Orbit**<br>Ice blue, near black | ![Foyer Orbit, light](docs/images/theme-foyer-orbit-light.jpg) | ![Foyer Orbit, dark](docs/images/theme-foyer-orbit-dark.jpg) |

## The `foyer` command

The installer adds this small command-line tool, for everything that happens outside the app. If Terminal does not know it, use `~/.local/bin/foyer`.

| Command | What it does |
| --- | --- |
| `foyer update` | Gets the newest Foyer and fits it to your T3 Code, in 1 to 2 minutes. It reloads the window |
| `foyer auto-update on` | Fits Foyer again by itself whenever T3 Code updates |
| `foyer rollback` | Goes back to the build before |
| `foyer uninstall` | Takes Foyer out. Your threads and T3 settings stay |

## If something looks wrong

| You see | Do this |
| --- | --- |
| A blank window, or you want plain T3 Code back | **View → Restore Bundled Frontend** |
| A part is missing after a T3 update | **Customize Foyer → Health** names it. Then run `foyer update` |
| T3 Code in a browser does not open | Add `?foyer=off` to the address, and `?foyer=on` to turn it on again |

## Credits

It started with a [video by @emilylai](https://x.com/emilylai/status/2135516570046874090), who built their own T3 Code. More ideas came from these projects:

- [Better T3](https://github.com/paolo-auletta/better-t3): a comment on a region of a picture
- [Agent Office](https://github.com/regisBafutwabo/agent-office): a warning when two agents edit one file
- [T3Pode](https://github.com/kyrkewood/t3pode): finding questions written as plain text
- [T3 Thread Tree](https://github.com/lakardion/t3-thread-tree): going from one waiting thread to the next
- [Captains](https://github.com/SoulSniper-V2/captains): install steps for a person and an agent side by side

The canvas is [Fleet](https://github.com/Lxvi101/t3-grid) by Levi B ([MIT](src/features/fleet/board/LICENSE)), with [Rough.js](https://roughjs.com), [perfect-freehand](https://github.com/steveruizok/perfect-freehand) and [Shantell Sans](https://shantellsans.com) ([OFL](src/features/fleet/board/fonts/OFL.txt)).

Photos from Wikimedia Commons: [Harbor](https://commons.wikimedia.org/wiki/File:Badebro_(Unsplash).jpg) by Pierre Rindsig, Valley by David Marcu, Coast by Salvatore Gerace, [Mist](https://commons.wikimedia.org/wiki/File:Misty_Mountains_(Unsplash_zR40wedS1aQ).jpg) by James Bloedel (all CC0), and Orbit by NASA Earth Observatory. The film's type is [Inter](https://rsms.me/inter/) (OFL).

[T3 Code](https://github.com/pingdotgg/t3code) is by T3 Tools, with its own license and terms. Foyer is not affiliated with them.
