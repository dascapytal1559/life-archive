#!/bin/sh
# Puts the store back as a night's backup left it, on the NAS, as the NAS account:
#   sh restore.sh 2027-01-05              replaces the live store, keeping it in before-restore-<time>/
#   sh restore.sh 2027-01-05 <folder>     copies that day into an empty folder, to look at or to test;
#                                         the server keeps running and the live store is not touched
# The dated copies share each file's bytes by hard link (backup.py), so a file is copied out of the
# day's folder, never moved: the other days keep it.
set -eu
DAY=${1:?which backup: a day such as 2027-01-05}
case "$DAY" in
  [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]|before-deploy) ;;
  *) echo 'invalid backup name' >&2; exit 1 ;;
esac
SCRATCH=${2:-}
DIR=$(cd "$(dirname "$0")" && pwd -P)
STORE=$DIR-store
BACKUPS=$DIR-backups
RUNS_AS=1915:100
# The server's own image, pinned as in install.sh.
PYTHON=python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
export PATH="$(dirname "$DIR")/.qpkg/container-station/bin:$PATH"
export DOCKER_CONFIG="$DIR/.docker"

# The day's copy is checked before anything is stopped or moved.
docker run --rm --network none --user "$RUNS_AS" -v "$BACKUPS":/backups:ro "$PYTHON" python -c '
import os, sqlite3, sys
path = f"/backups/{sys.argv[1]}/vault.db"
if not os.path.isfile(path):
    sys.exit(f"no backup for {sys.argv[1]}")
try:
    verdict = sqlite3.connect(f"file:{path}?immutable=1", uri=True).execute("PRAGMA integrity_check").fetchone()[0]
except sqlite3.DatabaseError:
    verdict = "not a database"
if verdict != "ok":
    sys.exit(f"the backup of {sys.argv[1]} fails its integrity check")
' "$DAY"

if [ -n "$SCRATCH" ]; then
  TARGET=$SCRATCH
  mkdir -p "$TARGET"
  docker run --rm --network none -v "$TARGET":/target "$PYTHON" sh -c '
    [ -z "$(ls -A /target)" ] || { echo "that folder is not empty" >&2; exit 1; }
    chown "$1" /target && chmod 700 /target' sh "$RUNS_AS"
else
  TARGET=$STORE
  docker stop gift-cards-vault >/dev/null
  # Whatever happens below, the server comes back, on whichever store is then in place.
  trap 'docker start gift-cards-vault >/dev/null' EXIT
fi

docker run --rm --network none --user "$RUNS_AS" -v "$TARGET":/store -v "$BACKUPS":/backups:ro \
  -v /etc/localtime:/etc/localtime:ro "$PYTHON" sh -c '
    set -eu
    umask 077
    if [ "$2" != scratch ]; then
      kept="/store/before-restore-$(date +%Y%m%d-%H%M%S)"
      mkdir "$kept"
      for old in /store/vault.db* /store/files; do
        if [ -e "$old" ]; then mv "$old" "$kept"/; fi
      done
      echo "the store being replaced is in $kept"
    fi
    cp "/backups/$1/vault.db" /store/vault.db
    cp -R "/backups/$1/files" /store/files
    python -c "import sqlite3; db = sqlite3.connect(\"/store/vault.db\"); print(\"cards:\", db.execute(\"SELECT count(*) FROM cards WHERE removed_at IS NULL\").fetchone()[0])"
    echo "restored $1"
  ' sh "$DAY" "${SCRATCH:+scratch}"
