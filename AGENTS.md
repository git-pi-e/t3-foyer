# For agents

## Install Foyer for a person

1. Read [install.sh](install.sh), or [install.ps1](install.ps1) on Windows. Its first lines say what it writes and where. Tell the person in three lines, and wait for their go.
2. Run it with the line in the [README](README.md#install). It worked when it ends with `Foyer is ready`.
3. Run `~/.local/bin/t3-foyer status`, or `~\.t3-foyer\bin\t3-foyer status` on Windows. `Foyer built for` and `T3 Code installed` have to name the same version.
4. Give the person the path it printed, and steps 2 and 3 of the README. Only they can click those.

## Rules

- `t3-foyer update` reloads the window if Foyer is already on, and unsent text can be lost. Tell the person first.
- Never open a second T3 Code window.
- Never write to `~/.t3/userdata`. Foyer itself only adds its four theme files there.
- Never switch the frontend, the theme or a setting for them.
- If it stops with an error, the old build is still in place. Report what it said and stop.

## Change the code

Read [docs/develop.md](docs/develop.md) first.
