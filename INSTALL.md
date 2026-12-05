# Install Farscape

This is a **web-only** application. The companion service runs on the host connected to the radio; use a browser to access Chat, Timeline, and settings. There is no native desktop message window.

## Debian / Ubuntu / Linux Mint

Run as the user who should own the service (do not run the installer with `sudo`):

```sh
git clone https://github.com/eastmesh/farscape.git
cd farscape
./scripts/install.sh
```

The installer installs Rust/build and Bluetooth packages, builds and tests the server, and enables a systemd user service at boot. A tray launcher is installed on graphical desktops with AppIndicator support.

Fresh installs listen on **all IPv4 interfaces** at port `8876`. On the host, open `http://127.0.0.1:8876/`. On another trusted LAN device, open `http://HOST_LAN_IP:8876/`.

To restrict access to this host only:

```sh
./scripts/install.sh --bind 127.0.0.1:8876
```

Options: `--bind IP:PORT`, `--no-tray` for headless systems, and `--skip-deps` when dependencies are already installed.

Update a clean checkout with:

```sh
./scripts/update.sh
```

This fetches EastMesh `main`, builds and tests before replacing the service executable, and restarts the service. Companion configuration and message history are preserved. `./scripts/update.sh --local` deliberately updates from the current checkout without fetching. For installer-managed services, Settings → Updates can check and install updates without a connected companion; the app is unauthenticated, so anyone with LAN access can trigger an update.

### Moving from meshcore-timeline

The old repository has a separate Git history and cannot be fast-forwarded to Farscape. Keep your old checkout, back up your service data, then clone Farscape into a new directory and run `./scripts/install.sh` from that checkout as the same service user. The installer preserves the configured bind address and existing companion configuration and message history. It rebuilds and restarts the service; connections will briefly be interrupted. Future updates use `eastmesh/farscape`. Do not delete your old checkout until you have verified the new installation.

## Run directly from source

Install Rust and OS dependencies, then run:

```sh
cargo run --locked                          # all IPv4 interfaces, port 8876
cargo run --locked -- --bind 127.0.0.1:8876 # loopback only
cargo run --locked -- --help
```

The service also accepts `MESHCORE_BIND=IP:PORT`. Its optional diagnostic commands are `--scan` and `--probe DEVICE`.

## Connect a companion

In the browser, open **Settings → Connection** and choose USB serial, Bluetooth LE, or TCP. Connect once; the service saves the profile after the companion responds and retries it after a restart. Use **Forget saved companion** to remove the stored profile. USB and Bluetooth discovery require the corresponding device and OS permissions on the host running the service.

Room passwords are saved only after room login succeeds and are stored in the service’s private data directory. **Log out** removes the saved room password.

## Security warning

The browser UI has **no login or TLS**. Any device that can reach the service can read conversations, send through the companion, alter radio configuration, and access sensitive identity operations. Bind only to a trusted network; do not port-forward or expose it to the public internet.

## Prebuilt downloads

[Releases](https://github.com/eastmesh/farscape/releases) include portable service builds for Linux x86_64 (`.tar.gz`), Windows x86_64 (`.zip`) and macOS Apple Silicon and Intel (`.tar.gz`). Unpack the archive and run `meshcore-rust-client` (`meshcore-rust-client.exe` on Windows); it accepts the same `--bind` option and `MESHCORE_BIND` variable as a source build. These builds run in the foreground: they are not installed as a service, don't start at boot, and don't use Settings → Updates.

### Verify downloads

Check an archive's SHA-256 against the release's `SHA256SUMS.txt`, for example with `sha256sum -c SHA256SUMS.txt --ignore-missing` on Linux or `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` on macOS.

The project is licensed under GPL-3.0-only. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
