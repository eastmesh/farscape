#!/bin/sh
set -eu
root="$HOME/Applications/Farscape"
mkdir -p "$root"
cp "$PWD/farscape" "$root/farscape"
chmod 755 "$root/farscape"
for f in LICENSE THIRD-PARTY-NOTICES.txt; do [ ! -f "$PWD/$f" ] || cp "$PWD/$f" "$root/$f"; done
launch="$HOME/Library/LaunchAgents/org.eastmesh.farscape.plist"
mkdir -p "$(dirname "$launch")"
cat > "$launch" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>org.eastmesh.farscape</string>
<key>ProgramArguments</key><array><string>$root/farscape</string><string>--web</string><string>127.0.0.1:8876</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)" "$launch" 2>/dev/null || true
# Versions before the rename installed the binary as meshcore-rust-client.
rm -f "$root/meshcore-rust-client"
launchctl bootstrap "gui/$(id -u)" "$launch"
echo 'Farscape installed and started. Open http://127.0.0.1:8876/ in your browser.'
echo 'Uninstall with ./uninstall.sh. User data is preserved.'
