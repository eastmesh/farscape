#!/usr/bin/env python3
"""Detached service updater; its CLI accepts only fixed operation names."""
import json
import fcntl
import os
from pathlib import Path
import re
import subprocess
import sys

REMOTE = 'https://github.com/eastmesh/farscape.git'

def write_status(config, state, message, latest=None):
    path = config / 'update-status.json'
    temporary = config / ('update-status.%s.tmp' % os.getpid())
    with temporary.open('w') as stream:
        os.chmod(temporary, 0o600)
        json.dump({'state': state, 'message': message, 'latest': latest}, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)

def run(op, config, remote=REMOTE):
    # Share the same open file description with update.sh so it can re-lock
    # without deadlocking while checks and installation remain serialized.
    with (config / 'update.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError('Another update is running (lock busy)') from error
        return run_locked(op, config, remote, lock.fileno())

def run_locked(op, config, remote, lock_fd):
    latest = None
    try:
        if op not in ('check-update', 'install-update'):
            raise ValueError('Invalid operation')
        checkout = Path((config / 'checkout').read_text().strip())
        if not checkout.is_absolute() or not (checkout / '.git').exists():
            raise ValueError('Installed checkout is unavailable')
        installed = (config / 'installed-commit').read_text().strip()
        if not re.fullmatch(r'[0-9a-f]{40}', installed):
            raise ValueError('Installed commit is unknown; rerun the installer')
        write_status(config, 'checking', 'Checking EastMesh main')
        result = subprocess.run(['git', 'ls-remote', '--exit-code', remote, 'refs/heads/main'], capture_output=True, text=True, check=True, timeout=60, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
        latest = result.stdout.split()[0]
        if not re.fullmatch(r'[0-9a-f]{40}', latest):
            raise ValueError('Invalid remote revision')
        dirty = subprocess.check_output(['git', '-C', str(checkout), 'status', '--porcelain'], text=True)
        if dirty:
            raise ValueError('Checkout is dirty; update refused')
        head = subprocess.check_output(['git', '-C', str(checkout), 'rev-parse', 'HEAD'], text=True).strip()
        if subprocess.run(['git', '-C', str(checkout), 'merge-base', '--is-ancestor', installed, head]).returncode != 0:
            raise ValueError('Checkout does not contain the installed revision; update refused')
        subprocess.run(['git', '-C', str(checkout), 'fetch', '--no-tags', remote, 'refs/heads/main'], check=True, timeout=120, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
        fetched = subprocess.check_output(['git', '-C', str(checkout), 'rev-parse', 'FETCH_HEAD'], text=True).strip()
        if fetched != latest:
            raise ValueError('Upstream moved during check; retry')
        if subprocess.run(['git', '-C', str(checkout), 'merge-base', '--is-ancestor', installed, latest]).returncode != 0:
            raise ValueError('Upstream diverged from installed revision; update refused')
        if op == 'install-update' and latest != installed:
            write_status(config, 'installing', 'Building and restarting the service', latest)
            subprocess.run(['bash', str(checkout / 'scripts/update.sh'), '--expected', latest], cwd=checkout, check=True, pass_fds=(lock_fd,), env={**os.environ, 'GIT_TERMINAL_PROMPT': '0', 'MESHCORE_UPDATE_LOCK_FD': str(lock_fd)})
            installed = (config / 'installed-commit').read_text().strip()
            if installed != latest:
                raise ValueError('Installed revision does not match checked revision')
            write_status(config, 'ready', 'Update installed successfully', latest)
        else:
            write_status(config, 'ready', 'Update available' if latest != installed else 'Already up to date', latest)
    except (OSError, ValueError, subprocess.SubprocessError, IndexError) as error:
        write_status(config, 'error', 'Update failed: ' + str(error)[:300], latest)
        raise

if __name__ == '__main__':
    run(sys.argv[1] if len(sys.argv) == 2 else '', Path.home() / '.config/meshcore-timeline')
