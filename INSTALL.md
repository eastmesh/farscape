# Install Farscape

Farscape is a **web service**, not a native desktop messaging app. Install it on the computer connected to your MeshCore radio; use a browser on that computer or a trusted LAN device to open Chat and Timeline.

## Linux (Debian, Ubuntu, Linux Mint; x86_64)

Install the latest release with one command (no Rust or source build required):

```sh
curl -fsSL https://raw.githubusercontent.com/eastmesh/farscape/main/scripts/install-binary.sh | bash
```

The script downloads the GitHub release archive, checks its SHA-256, installs a per-user systemd service, and enables it so it starts when you log in. To have it start at boot without logging in, run `sudo loginctl enable-linger "$USER"` once. It needs `curl`, Python 3, `systemd`, and `sha256sum`; Bluetooth packages are handled by the host OS. To pin a version, download the script first and pass a tag, e.g. `bash install-binary.sh v0.9.5`, or `main` for the newest build of main. To bind to this computer only, set `FARSCAPE_BIND=127.0.0.1:8876` before running. Default `0.0.0.0:8876` allows trusted-LAN access.

Open `http://127.0.0.1:8876/` locally. A LAN client can use `http://HOST_LAN_IP:8876/`.

## Windows and macOS

Download the matching platform archive from [GitHub Releases](https://github.com/eastmesh/farscape/releases), extract it, and follow the included `INSTALL.txt`. The archives contain the native executable, setup/uninstall helpers, license, and third-party notices. The service opens in your browser at `http://127.0.0.1:8876/`. Like the Linux installer, they listen on `0.0.0.0:8876` so trusted-LAN devices can use `http://HOST_LAN_IP:8876/` (the installer prints the address); set `FARSCAPE_BIND=127.0.0.1:8876` before running `install.ps1` or `./install.sh` for local-only access. Windows may ask to allow Farscape through its firewall: allow private networks only. An existing Windows or macOS install keeps its old address until you run the new `install.ps1` or `./install.sh` again. macOS builds are provided for Apple Silicon and Intel; Windows is x86_64.

## Before updating

Back up any history you need to keep before running a build with 14-day retention. At startup and hourly, Farscape permanently removes older message and delivery records from its local history logs, including logs for disconnected radios. Check the host clock before starting.

## Updates and uninstall

Open **Settings → Updates** to check for and install updates on Linux, Windows and macOS. Updates are new releases: Farscape downloads the ready-built program for your computer with the system's `curl` and `tar` (included in Windows 10 and later and in macOS), checks its SHA-256, makes sure it runs, puts it in place (keeping the old one as `.previous` beside it) and restarts; configuration and history are preserved. A copy installed before this updater existed (0.9.5 or older) needs one last update by hand: on Linux rerun the install command; on Windows and macOS install the new release over it with its `INSTALL.txt`. Turn on **Pre-releases** in Settings → Updates to also be offered GitHub's build of every change to main (the `latest-main` pre-release, rebuilt after each change) and releases marked as pre-releases; they are newer but less tested. A copy installed on Linux from a git clone with `scripts/install.sh` is different: Settings → Updates fetches each update into the clone, builds and tests it there, so it needs no step by hand. It updates to the latest release, or with Pre-releases on to every change to EastMesh main. If its Settings → Updates says it wasn't installed with its installer, run `scripts/update.sh` in the clone once. On Windows and macOS, the archive's `uninstall.ps1` or `./uninstall.sh` removes the program and its startup task or LaunchAgent but keeps your data. On Linux there is no uninstall script; remove the service and program with:

```sh
systemctl --user disable --now meshcore-web-preview.service
rm -f ~/.config/systemd/user/meshcore-web-preview.service ~/.local/libexec/meshcore-web ~/.local/libexec/meshcore-web.previous
systemctl --user daemon-reload
```

Your companion profiles, settings and message history stay in the data folder; delete it separately only if you mean to erase them:

- Linux: `~/.local/state/meshcore-web/meshcore-client` (installer settings in `~/.config/meshcore-timeline`)
- Windows: `%APPDATA%\meshcore-client`
- macOS: `~/Library/Application Support/meshcore-client`

## HTTPS

To serve HTTPS (needed to install Farscape as an app, and for notifications), put a certificate and its private key, as PEM files, in the data folder above as `tls/cert.pem` and `tls/key.pem`, then restart the service. Use a certificate your devices trust; see "HTTPS and installing as an app" in [README.md](README.md).

## Reverse proxy

You can use any domain you control, or several names for one server. Point each DNS record at the proxy and configure the proxy to serve only those names at the site root (`/`). Farscape has no login. Restrict access to trusted users with a private network, VPN or authentication at the proxy. Block direct access to the backend from other machines.

For a proxy on the same computer, let it handle HTTPS and run Farscape on loopback without a local TLS certificate:

```sh
farscape --bind 127.0.0.1:8876 --trusted-proxy 127.0.0.1
```

Alternatively set `MESHCORE_TRUSTED_PROXY=127.0.0.1` in the service environment and restart it. The command-line option takes precedence. For the Linux binary installer, bind to loopback with `FARSCAPE_BIND=127.0.0.1:8876` at install time. Run `systemctl --user edit meshcore-web-preview.service`, add the following lines, save and run `systemctl --user restart meshcore-web-preview.service`.

```ini
[Service]
Environment=MESHCORE_TRUSTED_PROXY=127.0.0.1
```

Replace the example domains below with your own. Caddy preserves the browser's Host and sets the external scheme automatically for this HTTP backend.

```caddyfile
mesh.example.com, radio.example.com {
    reverse_proxy 127.0.0.1:8876
}
```

For nginx, use this location inside your HTTPS server block with the desired `server_name` and certificate. Configure the default server to reject unknown hostnames.

```nginx
location / {
    proxy_pass http://127.0.0.1:8876;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

If the proxy runs elsewhere, bind Farscape to a reachable private address and trust the proxy's exact IP as seen by Farscape. Use a dedicated address, since every client sharing it is trusted. Preserve the original `Host` including any nonstandard port, overwrite `X-Forwarded-Proto` with a single `https` or `http` value, and leave `Origin` and `Referer` intact. Farscape ignores `X-Forwarded-Host` and `X-Forwarded-For`. Without a configured proxy, direct HTTP still requires a numeric address.

## Connect a companion

In the browser, open **Settings → Connection** and choose USB serial, Bluetooth LE, or TCP. USB/Bluetooth discovery and permissions depend on the host OS. Connect once; the service saves the profile after the companion responds.

## Security warning

The web UI has **no login**, even over HTTPS. Any device that can reach it can read conversations, send through the companion, and alter radio configuration. Use a trusted network only; do not port-forward or expose it to the public internet.

## Optional Strudel audio

The main web client loads [@strudel/web 1.4.0](https://www.npmjs.com/package/@strudel/web/v/1.4.0) from the Farscape executable. The player and eight synthesizer presets work on a LAN without internet access. The browser checks the script's integrity. The optional sample library uses https://raw.githubusercontent.com, https://strudel.b-cdn.net (orchestral sounds) and https://felixroos.github.io (General MIDI instruments). Remote hosts see requests for online samples. Radio operation, built-in notes and bundled presets work without them. No Node.js installation or radio configuration is needed.

If a reverse proxy applies a security policy, check whether it blocks the sandboxed frame, data URL scripts or audio worklets. Keep the radio service private. Use a current browser and only run trusted JavaScript. See the [Strudel guide](docs/strudel.md).

## Run from source

For development, install Rust and the OS dependencies, then use `cargo run --locked`. The source installer `scripts/install.sh` is for development/source installations and builds locally; end users should use the release installer above.

The project is GPL-3.0-only. See `LICENSE` and `THIRD-PARTY-NOTICES.txt`.
