#!/bin/sh
set -eu
launch="$HOME/Library/LaunchAgents/org.eastmesh.farscape.plist"
launchctl bootout "gui/$(id -u)" "$launch" 2>/dev/null || true
rm -f "$launch"
rm -rf "$HOME/Applications/Farscape"
echo 'Farscape program files and startup agent removed. User data was not deleted.'
