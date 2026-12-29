#!/bin/sh
# First installation only. A code update reuses the existing container and Serve mapping (update.sh).
set -eu
DIR=$(cd "$(dirname "$0")" && pwd -P)
STORE=$DIR-store
BACKUPS=$DIR-backups
QPKG=$(dirname "$DIR")/.qpkg
RUNS_AS=1915:100
# Pin the same python:3.12-slim image in restore.sh and the host monitor's container baseline.
PYTHON=python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
export PATH="$QPKG/container-station/bin:$PATH" DOCKER_CONFIG="$DIR/.docker"
test -s "$DIR/config" && test -s "$DIR/origin" && test -s "$DIR/web/index.html" || exit 1
mkdir -p "$DIR/.docker" "$DIR/run"
mkdir -m 700 "$STORE" "$BACKUPS"
chmod 755 "$DIR"
# Only the service user and root may reach the socket: its caller supplies the authenticated identity.
docker run --rm --network none -v "$DIR":/app -v "$STORE":/store -v "$BACKUPS":/backups \
  "$PYTHON" sh -ec '
    grep -q "^MEMBERS=.*@" /app/config || exit 1
    chown "$1" /app/config /app/run /store /backups
    chmod 600 /app/config
    chmod 700 /app/run /store /backups
  ' sh "$RUNS_AS"

# The NAS clock governs expiry and the nightly backup.
docker run -d --name gift-cards-vault --restart unless-stopped \
  --log-opt max-size=1m --log-opt max-file=2 \
  --user "$RUNS_AS" --read-only --cap-drop ALL --security-opt no-new-privileges \
  --memory 128m --pids-limit 64 --cpus 0.5 --network none \
  -v "$DIR":/app:ro -v "$DIR/run":/run/vault -v "$STORE":/store -v "$BACKUPS":/backups \
  -v /etc/localtime:/etc/localtime:ro \
  "$PYTHON" python -B /app/server.py

# Serve keeps the path across restarts. The NAS account needs permission to publish it once.
sudo -n "$QPKG/Tailscale/tailscale" --socket=/tmp/tailscale/tailscaled.sock serve --bg --set-path /gift-cards "unix:$DIR/run/vault.sock"
