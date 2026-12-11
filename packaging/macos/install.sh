#!/bin/sh
set -eu
root="$HOME/Applications/Farscape"
# 0.0.0.0 lets phones and tablets on the same network open Farscape too.
# Set FARSCAPE_BIND=127.0.0.1:8876 before running this to keep it to this computer.
bind="${FARSCAPE_BIND:-0.0.0.0:8876}"
if ! printf '%s\n' "$bind" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}:[0-9]{1,5}$'; then
  echo 'FARSCAPE_BIND must be IPv4:PORT, e.g. 127.0.0.1:8876' >&2; exit 1
fi
port="${bind##*:}"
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
<key>ProgramArguments</key><array><string>$root/farscape</string><string>--web</string><string>$bind</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)" "$launch" 2>/dev/null || true
# Versions before the rename installed the binary as meshcore-rust-client.
rm -f "$root/meshcore-rust-client"
launchctl bootstrap "gui/$(id -u)" "$launch"
echo "Farscape installed and started. Open http://127.0.0.1:$port/ in your browser."
if [ "${bind%%:*}" = 0.0.0.0 ]; then
  for ifc in en0 en1; do
    ip=$(ipconfig getifaddr "$ifc" 2>/dev/null || true)
    [ -z "$ip" ] || echo "On your other devices, open http://$ip:$port/"
  done
  echo 'If macOS asks whether Farscape may accept incoming connections, choose Allow.'
fi
echo 'Uninstall with ./uninstall.sh. User data is preserved.'
