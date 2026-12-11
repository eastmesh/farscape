#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
source scripts/service-common.sh
bind=''; deps=1; tray=1
while (($#)); do
 case "$1" in
  --bind) bind=${2:?Missing IP:port}; shift;;
  --skip-deps) deps=0;;
  --no-tray) tray=0;;
  --help) echo 'Usage: scripts/install.sh [--bind IPv4:port] [--skip-deps] [--no-tray]'; exit;;
  *) die "Unknown option: $1";;
 esac
 shift
done
step 'Checking user service and bind address'
preflight
if [[ -z $bind ]]; then
 if [[ -f $config/bind ]]; then bind=$(<"$config/bind");
 elif [[ -e $unit ]]; then die 'Existing service: specify its address with --bind to adopt it';
 else bind=0.0.0.0:8876; fi
fi
validate_bind "$bind"
if ((deps)); then
 step 'Installing Debian/Ubuntu system dependencies (sudo)'
 packages=(build-essential ca-certificates curl git python3 systemd xdg-utils bluez)
 if ((tray)); then packages+=(python3-gi gir1.2-ayatanaappindicator3-0.1 gir1.2-gtk-3.0); fi
 sudo apt-get update
 sudo apt-get install -y --no-install-recommends "${packages[@]}"
else step 'Skipping OS package installation'; fi
step 'Checking Rust toolchain'
if ! command -v cargo >/dev/null; then
 tmp=$(mktemp); trap 'rm -f -- "$tmp"' EXIT
 curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs -o "$tmp"
 sh "$tmp" -y --profile minimal --no-modify-path
fi
build
step 'Installing service definition and enabling boot startup'
install -d -m700 "$config" "$state"
install -d "$(dirname "$unit")"
printf '%s\n' "$bind" > "$config/bind"
cat > "$unit" <<EOF
[Unit]
Description=Farscape MeshCore companion service
StartLimitIntervalSec=0
[Service]
Environment=XDG_DATA_HOME=%h/.local/state/meshcore-web
ExecStart=%h/.local/libexec/meshcore-web --web $bind
Restart=always
RestartSec=5s
UMask=0077
NoNewPrivileges=yes
[Install]
WantedBy=default.target
EOF
if [[ $(loginctl show-user "$USER" -p Linger --value) != yes ]]; then sudo loginctl enable-linger "$USER"; fi
systemctl --user daemon-reload
systemctl --user enable "$service"
if ((tray)); then install_tray; else step 'Skipping desktop tray'; fi
activate "$bind"
record_install || die 'Installed, but Settings → Updates could not be set up; run scripts/install.sh again'
step 'Install complete'
if [[ $bind == 0.0.0.0:* ]]; then echo "Listening on all IPv4 interfaces. For LAN access, open http://SERVER_IP:${bind##*:}/"; fi
echo "Open http://${bind/#0.0.0.0:/127.0.0.1:}/ and connect your companion once. No login or TLS; use a trusted LAN only."
if ((tray)); then echo 'Tray starts at desktop login. Open MeshCore Timeline Tray from the app menu to start it now.'; fi
