# Farscape

This project is a web-only MeshCore companion service. The browser is the UI; the host process connects to the radio and serves Chat, Timeline, and settings.

See [README.md](README.md) for the project overview and [INSTALL.md](INSTALL.md) for setup. Farscape is licensed under GPL-3.0-only (see [LICENSE](LICENSE)).

```sh
cargo test --locked
cargo run --locked                          # Web service on all IPv4 interfaces
cargo run --locked -- --bind 127.0.0.1:8876 # Loopback only
```

Linux installs use a systemd user service. The source installer (`scripts/install.sh`) turns on lingering so it starts at boot; the release installer starts it at login unless you turn lingering on yourself (see [INSTALL.md](INSTALL.md)). Updates preserve companion profiles, saved room credentials, and message history. New installs listen on all IPv4 interfaces; choose loopback or another specific bind address if the LAN exposure is not wanted.

There is no login or TLS. Treat the service as trusted-network-only: anyone able to reach it can operate the attached companion and access its conversations and settings.
