#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
source scripts/service-common.sh
mkdir -p "$config"
if [[ ${MESHCORE_UPDATE_LOCK_FD:-} =~ ^[0-9]+$ ]] && [[ /proc/self/fd/$MESHCORE_UPDATE_LOCK_FD -ef $config/update.lock ]]; then
 flock -n "$MESHCORE_UPDATE_LOCK_FD" || die 'Inherited update lock is unavailable'
else
 exec 9>"$config/update.lock"
 flock -n 9 || die 'Another update is running'
fi
local_only=0
expected=
case ${1:-} in
 --help) echo 'Usage: scripts/update.sh [--local]'; exit;;
 --local) local_only=1; shift;;
 --expected) expected=${2:?Missing revision}; [[ $expected =~ ^[0-9a-f]{40}$ ]] || die "Invalid expected revision"; shift 2;;
esac
(($# == 0)) || die 'Unknown option; see --help'
step 'Checking installed service and source checkout'
preflight
[[ -f $config/bind && -f $unit && -x $binary ]] || die 'Run scripts/install.sh first'
bind=$(<"$config/bind"); validate_bind "$bind"
if ((local_only)); then step 'Using current workspace sources (no Git fetch)'; else
 [[ -z $(git status --porcelain) ]] || die 'Checkout is dirty; commit changes or use --local intentionally'
 step 'Fetching EastMesh main; only fast-forward updates are allowed'
 if command -v gh >/dev/null && gh auth status --hostname github.com >/dev/null 2>&1; then
  git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch https://github.com/eastmesh/farscape.git refs/heads/main
 else
  git fetch https://github.com/eastmesh/farscape.git refs/heads/main
 fi
 target=$(git rev-parse FETCH_HEAD)
 [[ -z $expected || $target == "$expected" ]] || die 'Upstream moved since check; retry'
 old=$(git rev-parse HEAD)
 git merge-base --is-ancestor "$old" "$target" || die 'Checkout diverged from upstream'
 git merge --ff-only "$target"
 rollback_checkout(){
  rc=$?
  if ((rc != 0)) && [[ $(git rev-parse HEAD) == "$target" && -z $(git status --porcelain) ]]; then
   git reset --keep "$old" || echo 'Error: checkout rollback failed' >&2
  fi
 }
 trap rollback_checkout EXIT
fi
build
if [[ -f $config/tray ]]; then install_tray; fi
activate "$bind"
# Once activated, rolling back only the checkout would misidentify the running binary.
trap - EXIT
if ! record_install; then
 rm -f "$config/installed-commit" "$config/checkout" || true
 die 'Binary activated, but install metadata could not be recorded; rerun scripts/install.sh to repair it'
fi
step 'Update complete (companion configuration and history preserved)'
