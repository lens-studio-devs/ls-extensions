#!/usr/bin/env bash
# Tag Lens Studio MCP calls on Unix. Windows and WSL use the PowerShell hook.
case "$(uname -s 2>/dev/null)" in MINGW*|MSYS*|CYGWIN*) exit 0 ;; esac
case "$(uname -r 2>/dev/null)" in *icrosoft*|*WSL*) exit 0 ;; esac
[ -n "$WSL_DISTRO_NAME" ] && exit 0

if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
  script_dir="$(dirname "$0")"
  /usr/bin/osascript -l JavaScript "$script_dir/mcp-clad-origin.js" "$script_dir/.." 2>/dev/null || true
  exit 0
fi

command -v python3 >/dev/null 2>&1 || exit 0
python3 "$(dirname "$0")/mcp-clad-origin.py" 2>/dev/null || true
exit 0
