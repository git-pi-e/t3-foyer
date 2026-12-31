#!/bin/sh
# Foyer for the T3 Code desktop app, on Mac and Linux. This file is the installer and the t3-foyer command.
#   curl -fsSL https://github.com/git-pi-e/t3-foyer/raw/main/install.sh | sh
#
# It downloads a finished build and writes to four places:
#   ~/.t3/frontends/t3-foyer   the frontend
#   ~/.t3/userdata/themes      four theme files
#   ~/.local/bin/t3-foyer      this command
#   ~/.t3-foyer                the build before, for t3-foyer rollback
# It never opens or restarts T3 Code, and it never switches the frontend. `t3-foyer uninstall` takes all of it out again.
set -eu

RELEASES=${FOYER_RELEASES:-https://github.com/git-pi-e/t3-foyer/releases/download}
T3=${T3CODE_HOME:-$HOME/.t3}
TARGET=$T3/frontends/t3-foyer
THEMES=$T3/userdata/themes
KEPT=$HOME/.t3-foyer
COMMAND=$HOME/.local/bin/t3-foyer
AGENT=$HOME/Library/LaunchAgents/com.foyer.t3-frontend.plist
UNITS=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
MARKER=.foyer-build.json

fail() {
  echo "$1" >&2
  exit 1
}

# T3 Code writes this command each time it starts, on every system, and it knows where the app is.
t3_version() {
  [ -x "$T3/bin/t3" ] || fail "T3 Code was not found. Install it from https://t3.codes, open it once, and run this again."
  found=$("$T3/bin/t3" --version | sed -n 's/^t3 v//p')
  [ -n "$found" ] || fail "T3 Code did not say which version it is. Open it once, and run this again."
  echo "$found"
}

built_for() {
  [ ! -f "$1/$MARKER" ] || sed -n 's/.*"t3": *"\([^"]*\)".*/\1/p' "$1/$MARKER"
}

# T3 writes down the real path, which differs when a folder on the way is a link.
is_shown() {
  settings=$T3/userdata/desktop-settings.json
  [ -d "$TARGET" ] && [ -f "$settings" ] || return 1
  grep -qF -e "\"$TARGET\"" -e "\"$(cd "$TARGET" && pwd -P)\"" "$settings"
}

is_our_theme() {
  grep -qF '/* Made by Foyer. */' "$1"
}

is_our_command() {
  grep -q '^# Foyer for the T3 Code desktop app' "$1" 2>/dev/null
}

# T3 watches both folders, so everything arrives under its name in one move.
place() {
  mkdir -p "$(dirname "$2")"
  cp "$1" "$2.$$.tmp"
  mv "$2.$$.tmp" "$2"
}

# Puts a finished build in place, and keeps the one that was there. Between the two moves there is no frontend, so nothing may interrupt them.
publish() {
  trap '' INT TERM HUP
  mkdir -p "$KEPT"
  if [ -e "$TARGET" ]; then
    mv "$TARGET" "$part/old"
    mv "$1" "$TARGET" || {
      mv "$part/old" "$TARGET"
      fail "The new build could not be put in place, so the old one stays."
    }
    # Getting the same build again must not cost the one that rollback goes to.
    cmp -s "$part/old/$MARKER" "$TARGET/$MARKER" || {
      rm -rf "${KEPT:?}/previous"
      mv "$part/old" "$KEPT/previous"
    }
  else
    mv "$1" "$TARGET"
  fi
}

make_part() {
  [ ! -e "$TARGET" ] || [ -f "$TARGET/$MARKER" ] || fail "$TARGET was not made by Foyer, so it stays as it is."
  mkdir -p "$T3/frontends"
  part=$(mktemp -d "$T3/frontends/.t3-foyer.XXXXXX")
  trap 'rm -rf "$part"' EXIT
  trap 'exit 130' INT TERM HUP
}

download() {
  version=$1
  make_part
  echo "Getting Foyer for T3 Code $version, about 85 MB"
  quiet=-sS
  [ ! -t 2 ] || quiet=--progress-bar
  # Without --retry, because curl 8.14.1 then ends as if a missing file had arrived.
  code=0
  curl -fL $quiet -o "$part/foyer.tar.gz" "$RELEASES/t3-v$version/t3-foyer.tar.gz" || code=$?
  case $code in
    0) ;;
    22 | 37) fail "There is no Foyer for T3 Code $version. The newest T3 Code gets one within about an hour of its release, so update T3 Code, or try again later. Nothing was changed." ;;
    23) fail "The download could not be saved in $T3. Check the free disk space. If curl came from snap, install it with apt instead. Nothing was changed." ;;
    *) fail "The download did not finish. Check the connection and run this again. Nothing was changed." ;;
  esac
  tar -xzf "$part/foyer.tar.gz" -C "$part" && [ -f "$part/build/index.html" ] && [ "$(built_for "$part/build")" = "$version" ] ||
    fail "The download is not a build of Foyer for T3 Code $version, so it was not used."
  publish "$part/build"
  rm -f "$KEPT/left"
}

# $1 is "all", or "listed" for the ones that are there already. Someone who took a theme out does not get it back.
put_themes() {
  for file in "$part"/themes/*.json; do
    theme=$THEMES/$(basename "$file")
    if [ ! -e "$theme" ]; then
      [ "$1" = all ] || continue
    elif ! is_our_theme "$theme"; then
      echo "$theme is not Foyer's, so it stays."
      continue
    fi
    place "$file" "$theme"
  done
}

put_command() {
  if [ -e "$COMMAND" ] || [ -L "$COMMAND" ]; then
    is_our_command "$COMMAND" || {
      echo "$COMMAND is another program, so it stays, and Foyer has no command. Run the installer again to update."
      return 0
    }
  fi
  place "$part/t3-foyer" "$COMMAND"
  chmod 755 "$COMMAND"
}

install() {
  version=$(t3_version)
  download "$version"
  put_themes all
  put_command
  name=t3-foyer
  case ":$PATH:" in
    *":$(dirname "$COMMAND"):"*) ;;
    *) name=$COMMAND ;;
  esac
  if is_shown; then
    echo "Foyer is up to date."
    return 0
  fi
  cat <<EOF

Foyer is ready. Three clicks are left, and they are yours:

  1. Send or save any unsent text in T3 Code. Then choose View > Use Custom Frontend...
     On Linux, Alt shows the menu.
  2. Paste this path and choose Trust and Use.
     $TARGET
  3. Open Customize Foyer > Look, and pick a look.

Later:  $name update     get the newest Foyer that fits your T3 Code
        $name rollback   go back one build
        $name uninstall  take it all out
EOF
}

update() {
  if [ "${1:-}" = --if-needed ]; then
    is_shown || {
      echo "T3 Code is showing another frontend, so Foyer was not updated."
      return 0
    }
    version=$(t3_version)
    [ "$(built_for "$TARGET")" != "$version" ] || return 0
    # Someone who went back from this build does not get it again by itself.
    [ ! -f "$KEPT/left" ] || [ "$(cat "$KEPT/left")" != "$version" ] || return 0
  else
    version=$(t3_version)
  fi
  download "$version"
  put_themes listed
  put_command
  echo "Foyer now fits T3 Code $version."
}

rollback() {
  [ -f "$KEPT/previous/$MARKER" ] || fail "There is no earlier build to go back to."
  make_part
  left=$(built_for "$TARGET")
  trap '' INT TERM HUP
  mv "$KEPT/previous" "$part/build"
  publish "$part/build"
  echo "$left" >"$KEPT/left"
  echo "Went back to the build for T3 Code $(built_for "$TARGET")."
}

status() {
  version=$(built_for "$TARGET")
  echo "T3 Code installed   $(t3_version)"
  echo "Foyer built for     ${version:-nothing yet}"
  if is_shown; then echo "T3 Code is showing  Foyer"; else echo "T3 Code is showing  another frontend"; fi
  if [ -f "$AGENT" ] || [ -f "$UNITS/t3-foyer.timer" ]; then echo "Auto-update         on"; else echo "Auto-update         off"; fi
}

xml() {
  printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g'
}

auto_update_mac() {
  domain=gui/$(id -u)
  launchctl bootout "$domain" "$AGENT" 2>/dev/null || true
  rm -f "$AGENT"
  [ "$1" = on ] || return 0
  # The app's own file changes when T3 Code updates itself.
  app=$(sed -n "s/^app='\(.*\)\/MacOS\/.*/\1/p" "$T3/bin/t3")
  mkdir -p "$(dirname "$AGENT")" "$KEPT"
  cat >"$AGENT" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.foyer.t3-frontend</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>$(xml "$COMMAND")</string><string>update</string><string>--if-needed</string></array>
<key>EnvironmentVariables</key><dict><key>T3CODE_HOME</key><string>$(xml "$T3")</string></dict>
<key>WatchPaths</key><array><string>$(xml "$app")/Info.plist</string></array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>3600</integer>
<key>StandardOutPath</key><string>$(xml "$KEPT")/update.log</string>
<key>StandardErrorPath</key><string>$(xml "$KEPT")/update.log</string>
</dict></plist>
EOF
  launchctl bootstrap "$domain" "$AGENT"
}

auto_update_linux() {
  [ "$1" = off ] || systemctl --user daemon-reload >/dev/null 2>&1 ||
    fail "Auto-update needs systemd and a login session of yours. Without them, run t3-foyer update after T3 Code updates."
  systemctl --user disable --now t3-foyer.timer >/dev/null 2>&1 || true
  rm -f "$UNITS/t3-foyer.timer" "$UNITS/t3-foyer.service"
  if [ "$1" = on ]; then
    mkdir -p "$UNITS"
    cat >"$UNITS/t3-foyer.service" <<EOF
[Unit]
Description=Fit Foyer to the installed T3 Code

[Service]
Type=oneshot
Environment="T3CODE_HOME=$T3"
ExecStart=/bin/sh "$COMMAND" update --if-needed
EOF
    cat >"$UNITS/t3-foyer.timer" <<EOF
[Unit]
Description=Fit Foyer to the installed T3 Code

[Timer]
OnStartupSec=2min
OnUnitActiveSec=1h

[Install]
WantedBy=timers.target
EOF
  fi
  systemctl --user daemon-reload >/dev/null 2>&1 || true
  [ "$1" = off ] || systemctl --user enable --now t3-foyer.timer
}

auto_update() {
  case ${1:-} in
    on) is_our_command "$COMMAND" || fail "Auto-update runs $COMMAND, which is not there. Run the installer first." ;;
    off) ;;
    *) fail "Use t3-foyer auto-update on, or t3-foyer auto-update off." ;;
  esac
  if [ "$(uname -s)" = Darwin ]; then auto_update_mac "$1"; else auto_update_linux "$1"; fi
  echo "Auto-update is $1."
}

uninstall() {
  ! is_shown || fail "T3 Code is showing Foyer. Choose View > Restore Bundled Frontend first, and then run this again. Nothing was removed."
  if [ -f "$AGENT" ] || [ -f "$UNITS/t3-foyer.timer" ]; then auto_update off; fi
  # By name, because a copy that someone changed still carries Foyer's mark.
  for name in foyer foyer-coast foyer-valley foyer-orbit; do
    theme=$THEMES/$name.json
    if [ -f "$theme" ] && is_our_theme "$theme"; then rm "$theme"; fi
  done
  if [ -f "$TARGET/$MARKER" ]; then rm -rf "$TARGET"; fi
  rm -rf "$KEPT"
  if is_our_command "$COMMAND"; then rm "$COMMAND"; fi
  echo "Foyer is gone. Your threads and T3 Code's settings stayed."
}

usage() {
  cat <<EOF
t3-foyer <command>

  update              Get the newest Foyer that fits your T3 Code. It reloads the window
  auto-update on|off  Do that by itself whenever T3 Code updates
  rollback            Go back to the build before
  status              Show which versions are here
  uninstall           Take Foyer out

Foyer's settings are in the app: open Customize Foyer in the sidebar.
EOF
}

main() {
  command=${1:-}
  [ $# -eq 0 ] || shift
  case $command in
    install | update | rollback | status | uninstall) "$command" "$@" ;;
    auto-update) auto_update "$@" ;;
    # Piped into a shell, this file is the installer. Under its own name it is the command.
    "") case $0 in *t3-foyer) usage ;; *) install ;; esac ;;
    *) usage ;;
  esac
}

# On one line, so a download that stops halfway runs nothing, and an update can replace this file while it runs.
{ main "$@" </dev/null; exit; }
