#!/usr/bin/env bash
set -Eeuo pipefail

REPO="eastmesh/farscape"
VERSION="${1:-latest}"
BIND="${FARSCAPE_BIND:-0.0.0.0:8876}"
case "$VERSION" in
  latest) API="https://api.github.com/repos/$REPO/releases/latest" ;;
  v*) API="https://api.github.com/repos/$REPO/releases/tags/$VERSION" ;;
  main) API="https://api.github.com/repos/$REPO/releases/tags/latest-main" ;;
  *) echo 'Usage: install-binary.sh [vX.Y.Z | main]' >&2; exit 2 ;;
esac
[[ $EUID -ne 0 ]] || { echo 'Run as your normal user, not with sudo.' >&2; exit 1; }
for cmd in curl python3 systemctl install sha256sum; do command -v "$cmd" >/dev/null || { echo "Missing required command: $cmd" >&2; exit 1; }; done
python3 - "$BIND" <<'PY'
import ipaddress,sys
try:
    host, port = sys.argv[1].split(':')
    ipaddress.IPv4Address(host)
    assert 1 <= int(port) <= 65535 and str(int(port)) == port
except Exception:
    raise SystemExit('FARSACPE_BIND must be IPv4:PORT, e.g. 127.0.0.1:8876')
PY
systemctl --user show-environment >/dev/null || { echo 'A systemd user session is required.' >&2; exit 1; }
step(){ printf '\n==> %s\n' "$*"; }
step 'Detecting Linux x86_64 release archive'
architecture=$(uname -m)
[[ $architecture == x86_64 ]] || { echo "Unsupported architecture: $architecture (release provides x86_64)." >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl --fail --silent --show-error --location "$API" -o "$work/release.json"
readarray -t fields < <(python3 - "$work/release.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assets={a['name']:a['browser_download_url'] for a in r.get('assets',[])}
archive=next((n for n in assets if n.endswith('-linux-x86_64.tar.gz')),None)
if not archive or 'SHA256SUMS.txt' not in assets: raise SystemExit('Release is missing Linux archive or checksum manifest')
print(r['tag_name']); print(archive); print(assets[archive]); print(assets['SHA256SUMS.txt'])
PY
)
tag=${fields[0]}; archive=${fields[1]}; url=${fields[2]}; sums=${fields[3]}
step "Downloading Farscape $tag and verifying SHA-256"
curl --fail --silent --show-error --location "$url" -o "$work/$archive"
curl --fail --silent --show-error --location "$sums" -o "$work/SHA256SUMS.txt"
(cd "$work" && sha256sum -c SHA256SUMS.txt --ignore-missing)
tar -xzf "$work/$archive" -C "$work"
# Releases before the binary was renamed to farscape used meshcore-rust-client.
for BIN in farscape meshcore-rust-client; do
  package="$work/$BIN-$tag-linux-x86_64"
  [[ -x "$package/$BIN" ]] && break
done
[[ -x "$package/$BIN" ]] || { echo 'Archive is missing the executable.' >&2; exit 1; }
step 'Installing verified binary and user service'
config="${XDG_CONFIG_HOME:-$HOME/.config}/meshcore-timeline"
state="$HOME/.local/state/meshcore-web"
binary="$HOME/.local/libexec/meshcore-web"
unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/meshcore-web-preview.service"
install -d -m700 "$config" "$state" "$(dirname "$binary")" "$(dirname "$unit")" "$HOME/.local/share/licenses/farscape"
install -m755 "$package/$BIN" "$binary.new"
if [[ -x "$binary" ]]; then cp -p "$binary" "$binary.previous"; fi
mv -f "$binary.new" "$binary"
# Farscape updates itself from these downloads now (Settings → Updates); clear away the old git-based updater.
rm -f "$HOME/.local/libexec/meshcore-update-worker.py" "$config/checkout" "$config/installed-commit" "$config/update-status.json"
for f in LICENSE THIRD-PARTY-NOTICES.txt; do [[ ! -f "$package/$f" ]] || install -m644 "$package/$f" "$HOME/.local/share/licenses/farscape/$f"; done
printf '%s\n' "$BIND" > "$config/bind"
cat > "$unit" <<EOF
[Unit]
Description=Farscape MeshCore companion service
After=network.target
[Service]
Environment=XDG_DATA_HOME=%h/.local/state/meshcore-web
ExecStart=%h/.local/libexec/meshcore-web --web $BIND
Restart=on-failure
RestartSec=5s
UMask=0077
NoNewPrivileges=yes
[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload
systemctl --user enable --now meshcore-web-preview.service
step 'Install complete'
echo "Open http://${BIND/#0.0.0.0/127.0.0.1}/ in a browser."
echo 'Farscape has no login or TLS; use only on a trusted network.'
echo 'Configuration and history remain in ~/.local/state/meshcore-web on reinstall; uninstall removes the service and binary but keeps that data.'
