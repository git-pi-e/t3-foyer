# For agents

## Install Foyer for a person

1. Read [install.sh](install.sh). Its first lines say what it writes and where. Tell the person in three lines, and wait for their go.
2. Run it: `curl -fsSL https://github.com/git-pi-e/t3-foyer/raw/main/install.sh | bash`. It worked when it ends with `Foyer is ready`.
3. Run `~/.local/bin/foyer status`. `Foyer built for` and `T3 Code installed` have to name the same version.
4. Give the person the path it printed, and steps 2 and 3 of the [README](README.md#install). Only they can click those.

## Rules

- `foyer update` reloads the window if Foyer is already on, and unsent text can be lost. Tell the person first.
- Never open a second T3 Code window.
- Never write to `~/.t3/userdata`. Foyer itself only adds its four theme files there.
- Never switch the frontend, the theme or a setting for them.
- If `foyer update` names connection points that do not fit, it still published. Name them, and point to **Customize Foyer → Health**.
- If it stops with an error, the old build is still in place. Report the last ten lines and stop.

## Change the code

Read [docs/develop.md](docs/develop.md) first.
