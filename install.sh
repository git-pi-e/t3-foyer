#!/bin/bash
# Installs Foyer for the T3 Code desktop app on a Mac:
#   curl -fsSL https://raw.githubusercontent.com/git-pi-e/t3.pi-frontend/main/install.sh | bash
#
# It writes to three places: ~/.foyer, the link ~/.local/bin/foyer, and the frontends and themes folders in ~/.t3.
# It never opens or restarts T3 Code, and it never switches the frontend. `foyer uninstall` takes all of it out again.
set -euo pipefail

REPOSITORY=${FOYER_REPOSITORY:-https://github.com/git-pi-e/t3.pi-frontend.git}
FOLDER=${FOYER_HOME:-$HOME/.foyer}
LINK=$HOME/.local/bin/foyer

fail() {
  echo "$1" >&2
  exit 1
}

has_t3() {
  local folder name
  [ -n "${T3_APP:-}" ] && [ -d "$T3_APP" ] && return 0
  for folder in /Applications "$HOME/Applications"; do
    for name in "T3 Code (Nightly)" "T3 Code (Beta)" "T3 Code (Alpha)" "T3 Code"; do
      [ -d "$folder/$name.app" ] && return 0
    done
  done
  return 1
}

main() {
  [ "$(uname -s)" = Darwin ] || fail "Foyer needs a Mac for now."
  has_t3 || fail "T3 Code is not in Applications. Install it from https://t3.codes, open it once, and run this again. If it is somewhere else, set T3_APP to the app first."
  # Without Apple's tools, git is only a stand-in that opens a dialog.
  if [ "$(command -v git)" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; then
    fail "Git is missing. Run xcode-select --install, wait for it to finish, and run this again."
  fi
  command -v git >/dev/null || fail "Git is missing. Run xcode-select --install and run this again."

  if [ -f "$FOLDER/.state/installed" ]; then
    echo "Foyer is in $FOLDER already, so this updates it."
  elif [ -e "$FOLDER" ]; then
    fail "$FOLDER exists, and Foyer did not make it. Move it away, or set FOYER_HOME to another folder."
  else
    echo "Getting Foyer. All of this takes 5 to 20 minutes, and most of it is downloads."
    git clone --quiet --depth 1 "$REPOSITORY" "$FOLDER" </dev/null
    mkdir -p "$FOLDER/.state"
    touch "$FOLDER/.state/installed"
  fi

  FOLDER=$(cd "$FOLDER" && pwd -P)
  local foyer=$FOLDER/bin/foyer
  local name=foyer
  mkdir -p "$(dirname "$LINK")"
  if [ ! -e "$LINK" ] || [ "$LINK" -ef "$foyer" ]; then
    ln -sfn "$foyer" "$LINK"
    case ":$PATH:" in
      *":$(dirname "$LINK"):"*) ;;
      *) name=$LINK ;;
    esac
  else
    echo "$LINK is another program, so it stays. Use $foyer instead."
    name=$foyer
  fi

  "$foyer" update </dev/null
  "$foyer" themes install </dev/null

  local copied=""
  # Only for a person at a terminal, so an agent does not replace what they copied last.
  if [ -t 1 ] && printf '%s' "$HOME/.t3/frontends/t3-foyer" | pbcopy 2>/dev/null; then copied=" It is on your clipboard."; fi
  cat <<EOF

Foyer is ready. Three clicks are left, and they are yours:

  1. Send or save any unsent text in T3 Code. Then choose View → Use Custom Frontend…
  2. Paste this path and choose Trust and Use.$copied
     $HOME/.t3/frontends/t3-foyer
  3. Open Customize Foyer → Look, and pick a look.

Later:  $name update     match a T3 Code update, and get the newest Foyer
        $name rollback   go back one build
        $name uninstall  take it all out
EOF
}

# Bash has read the whole script by now, so a download that stops halfway runs nothing.
main "$@"
