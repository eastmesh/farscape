export PATH="$HOME/.cargo/bin:$PATH"
service=meshcore-web-preview.service
unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$service"
config="$HOME/.config/meshcore-timeline"
state="$HOME/.local/state/meshcore-web"
binary="$HOME/.local/libexec/meshcore-web"
step(){ printf '\n==> %s\n' "$*"; }
die(){ echo "Error: $*" >&2; exit 1; }
preflight(){
 [[ $EUID != 0 ]] || die 'Run as the account that will own the service (not sudo)'
 systemctl --user show-environment >/dev/null || die 'A systemd user session is required'
}
validate_bind(){
 python3 - "$1" <<'PY'
import ipaddress,sys
try:
    host, port = sys.argv[1].split(':')
    ipaddress.IPv4Address(host)
    assert port.isascii() and port.isdecimal() and 1 <= int(port) <= 65535 and str(int(port)) == port
except (ValueError, AssertionError):
    sys.exit('Use an IPv4 address and port, e.g. 127.0.0.1:8876')
PY
}
build(){
 step 'Building locked release and running Rust tests'
 export CARGO_TARGET_DIR="$PWD/target"
 cargo build --release --locked
 cargo test --locked
}
# A copy installed from a git clone updates the way it was installed: Settings → Updates runs the update worker,
# which fetches main and runs scripts/update.sh. Record the clone and the commit now running for it.
record_install(){
 install -m755 scripts/update-worker.py "$HOME/.local/libexec/meshcore-update-worker.py" || return
 if git rev-parse --verify HEAD >/dev/null 2>&1 && [[ -z $(git status --porcelain) ]]; then
  pwd -P > "$config/checkout.new" || return; mv -f "$config/checkout.new" "$config/checkout" || return
  git rev-parse HEAD > "$config/installed-commit.new" || return; mv -f "$config/installed-commit.new" "$config/installed-commit" || return
 else
  rm -f "$config/checkout" "$config/installed-commit"
 fi
}
install_tray(){
 step 'Installing tray launcher and desktop-login autostart'
 local share="$HOME/.local/share" desktop="$HOME/.local/share/applications/meshcore-timeline-tray.desktop"
 local auto="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
 install -d "$share/meshcore-timeline" "$(dirname "$desktop")" "$auto"
 install -m755 scripts/meshcore-tray.py "$share/meshcore-timeline/tray.py"
 install -m644 packaging/icons/meshcore-48.png "$share/meshcore-timeline/icon.png"
 printf '[Desktop Entry]\nType=Application\nName=MeshCore Timeline Tray\nExec=/usr/bin/python3 "%s"\nIcon=%s\nTerminal=false\n' "$share/meshcore-timeline/tray.py" "$share/meshcore-timeline/icon.png" > "$desktop"
 install -m644 "$desktop" "$auto/meshcore-timeline-tray.desktop"
 touch "$config/tray"
}
activate(){
 local bind=$1 had=0
 local probe=${bind/#0.0.0.0:/127.0.0.1:}
 step 'Installing binary atomically; retaining previous build'
 install -d "$(dirname "$binary")"
 if [[ -x $binary ]]; then cp -p "$binary" "$binary.previous"; had=1; fi
 install -m755 target/release/farscape "$binary.new"
 mv -f "$binary.new" "$binary"
 step 'Starting or restarting the service (briefly disconnects the companion)'
 local pid
 if systemctl --user restart "$service" &&
    curl --noproxy '*' --retry 5 --retry-connrefused --max-time 3 -fsS "http://$probe/api/state" | python3 -c 'import json,sys; assert "connection" in json.load(sys.stdin)' &&
    pid=$(systemctl --user show "$service" -p MainPID --value) && cmp -s "$binary" "/proc/$pid/exe"; then
  step "Verified replacement process and API at http://$probe/"
 else
  step 'Verification failed; rolling back executable'
  if ((had)); then install -m755 "$binary.previous" "$binary.new"; mv -f "$binary.new" "$binary"; systemctl --user restart "$service" || true;
  else systemctl --user disable --now "$service" || true; fi
  die "Check journalctl --user -u $service"
 fi
}
