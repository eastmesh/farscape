#!/usr/bin/env python3
"""Detached service updater for a copy installed from a git clone; its CLI accepts only fixed names.

`update-worker.py OPERATION [CHANNEL]`: OPERATION is check-update or install-update. CHANNEL is release (the
default: the release GitHub shows as Latest) or main (every change to EastMesh main). Either way the update is built
from source in the clone by scripts/update.sh.
"""
import json
import fcntl
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.request

REMOTE = 'https://github.com/eastmesh/farscape.git'
LATEST_RELEASE = 'https://api.github.com/repos/eastmesh/farscape/releases/latest'
OPERATIONS = ('check-update', 'install-update')
CHANNELS = ('release', 'main')
TAG = re.compile(r'v[0-9A-Za-z._-]{1,60}')

MAX_CHANGES = 300

def write_status(config, state, message, latest=None, changes=None, changes_from=None, channel=None, name=None, available=None):
    """`channel` is what was checked, `name` how to show `latest`, and `available` whether it is an update."""
    path = config / 'update-status.json'
    temporary = config / ('update-status.%s.tmp' % os.getpid())
    status = {'state': state, 'message': message, 'latest': latest}
    for key, value in (('channel', channel), ('name', name), ('available', available)):
        if value is not None:
            status[key] = value
    if changes:
        status['changes'] = changes
        status['changesFrom'] = changes_from
    else:
        # Nothing new (or still checking, or the check failed): keep showing the changes found last, so what the
        # last update brought stays readable until a newer update replaces it.
        try:
            previous = json.loads(path.read_text())
        except (OSError, ValueError):
            previous = {}
        if isinstance(previous, dict) and isinstance(previous.get('changes'), list) and previous['changes']:
            status['changes'] = previous['changes']
            status['changesFrom'] = previous.get('changesFrom')
    with temporary.open('w') as stream:
        os.chmod(temporary, 0o600)
        json.dump(status, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)

def changelog_sections(text):
    """CHANGELOG.md as [(heading, date or '', [change, ...])]: `## ` headings, one change per `- ` line."""
    sections = []
    for line in text.splitlines():
        if line.startswith('## '):
            heading = line[3:].strip()
            date = re.match(r'\d{4}-\d{2}-\d{2}', heading)
            sections.append((heading, date.group(0) if date else '', []))
        elif line.startswith('- ') and sections and line[2:].strip():
            sections[-1][2].append(line[2:].strip())
    return sections

def changelog_at(checkout, commit):
    result = subprocess.run(['git', '-C', str(checkout), 'show', '%s:CHANGELOG.md' % commit], capture_output=True)
    return result.stdout.decode('utf-8', 'replace') if result.returncode == 0 else None

def changes_between(checkout, installed, latest):
    """The changelog entries in `latest` that `installed` does not have, as [{'title', 'items'}], newest first. An
    installed revision older than the changelog gets every section dated on or after its own commit date."""
    newest = changelog_at(checkout, latest)
    if newest is None or installed == latest:
        return []
    current = changelog_at(checkout, installed)
    if current is not None:
        known = {item for _, _, items in changelog_sections(current) for item in items}
        wanted = lambda date, item: item not in known
    else:
        since = subprocess.check_output(['git', '-C', str(checkout), 'show', '-s', '--format=%cI', installed], text=True).strip()[:10]
        wanted = lambda date, item: bool(date) and date >= since
    changes, count = [], 0
    for heading, date, items in changelog_sections(newest):
        fresh = [item for item in items if wanted(date, item)][:MAX_CHANGES - count]
        if fresh:
            changes.append({'title': heading, 'items': fresh})
            count += len(fresh)
    return changes

def latest_release_tag():
    """The tag of the release GitHub shows as Latest: never a draft or a pre-release."""
    request = urllib.request.Request(LATEST_RELEASE, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'farscape-updater'})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            tag = json.load(response).get('tag_name')
    except urllib.error.HTTPError as error:
        raise ValueError('No release has been published yet' if error.code == 404 else 'GitHub answered %d' % error.code) from error
    if not isinstance(tag, str) or not TAG.fullmatch(tag):
        raise ValueError('The latest release has no usable tag')
    return tag

def is_ancestor(checkout, older, newer):
    return subprocess.run(['git', '-C', str(checkout), 'merge-base', '--is-ancestor', older, newer]).returncode == 0

def run(op, config, remote=REMOTE, channel='release', release_tag=latest_release_tag):
    # Share the same open file description with update.sh so it can re-lock
    # without deadlocking while checks and installation remain serialized.
    with (config / 'update.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError('Another update is running (lock busy)') from error
        return run_locked(op, config, remote, lock.fileno(), channel, release_tag)

def run_locked(op, config, remote, lock_fd, channel='release', release_tag=latest_release_tag):
    latest = None
    try:
        if op not in OPERATIONS:
            raise ValueError('Invalid operation')
        if channel not in CHANNELS:
            raise ValueError('Invalid update channel')
        checkout = Path((config / 'checkout').read_text().strip())
        if not checkout.is_absolute() or not (checkout / '.git').exists():
            raise ValueError('Installed checkout is unavailable')
        installed = (config / 'installed-commit').read_text().strip()
        if not re.fullmatch(r'[0-9a-f]{40}', installed):
            raise ValueError('Installed commit is unknown; rerun the installer')
        if channel == 'main':
            ref, what = 'refs/heads/main', 'EastMesh main'
        else:
            write_status(config, 'checking', 'Looking for the latest release', channel=channel)
            tag = release_tag()
            ref, what = 'refs/tags/' + tag, 'the latest release (%s)' % tag
        write_status(config, 'checking', 'Checking ' + what, channel=channel)
        dirty = subprocess.check_output(['git', '-C', str(checkout), 'status', '--porcelain'], text=True)
        if dirty:
            raise ValueError('Checkout is dirty; update refused')
        head = subprocess.check_output(['git', '-C', str(checkout), 'rev-parse', 'HEAD'], text=True).strip()
        if not is_ancestor(checkout, installed, head):
            raise ValueError('Checkout does not contain the installed revision; update refused')
        subprocess.run(['git', '-C', str(checkout), 'fetch', '--no-tags', remote, ref], check=True, timeout=120, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})
        latest = subprocess.check_output(['git', '-C', str(checkout), 'rev-parse', 'FETCH_HEAD^{commit}'], text=True).strip()
        if not re.fullmatch(r'[0-9a-f]{40}', latest):
            raise ValueError('Invalid remote revision')
        name = tag if channel == 'release' else 'main · ' + latest[:7]
        newer = latest != installed and is_ancestor(checkout, installed, latest)
        if latest != installed and not newer:
            if not is_ancestor(checkout, latest, installed):
                raise ValueError('%s has diverged from the installed revision; update refused' % what.capitalize())
            # Following releases after following main: wait for a release newer than this copy.
            write_status(config, 'ready', 'This copy is newer than %s.' % what, latest, channel=channel, name=name, available=False)
            return
        # What the update brings; a changelog that cannot be read never stops the update itself.
        try:
            changes = changes_between(checkout, installed, latest)
        except (OSError, subprocess.SubprocessError):
            changes = []
        changes_from = installed
        if op == 'install-update' and newer:
            write_status(config, 'installing', 'Building and restarting the service', latest, changes, changes_from, channel, name, False)
            command = ['bash', str(checkout / 'scripts/update.sh'), '--expected', latest]
            # Older update scripts know only main, and are only ever asked for it.
            if channel != 'main':
                command += ['--ref', ref]
            subprocess.run(command, cwd=checkout, check=True, pass_fds=(lock_fd,), env={**os.environ, 'GIT_TERMINAL_PROMPT': '0', 'MESHCORE_UPDATE_LOCK_FD': str(lock_fd)})
            installed = (config / 'installed-commit').read_text().strip()
            if installed != latest:
                raise ValueError('Installed revision does not match checked revision')
            write_status(config, 'ready', 'Update installed successfully', latest, changes, changes_from, channel, name, False)
        else:
            message = 'Update available: %s.' % name if newer else 'Farscape is up to date.'
            write_status(config, 'ready', message, latest, changes, changes_from, channel, name, newer)
    except (OSError, ValueError, subprocess.SubprocessError, IndexError) as error:
        write_status(config, 'error', 'Update failed: ' + str(error)[:300], latest, channel=channel if channel in CHANNELS else None)
        raise

if __name__ == '__main__':
    arguments = sys.argv[1:]
    if len(arguments) not in (1, 2):
        sys.exit('Usage: update-worker.py check-update|install-update [release|main]')
    run(arguments[0], Path.home() / '.config/meshcore-timeline', channel=arguments[1] if len(arguments) == 2 else 'release')
