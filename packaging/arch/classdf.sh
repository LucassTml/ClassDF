#!/bin/sh
# Extra options can go in ~/.config/classdf-flags.conf, one per line, for example:
#   --ozone-platform=x11
flags="${XDG_CONFIG_HOME:-$HOME/.config}/classdf-flags.conf"
set -- "$@"
if [ -r "$flags" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) ;; *) set -- "$line" "$@" ;; esac
  done < "$flags"
fi
exec /opt/classdf/classdf "$@"
