#!/bin/sh
# What only root may do on the site host, run by each npm run site-host -- deploy (server/siteHost/deploy.ts) in a
# one-off privileged container of the site-visits image (run as root, the host's processes in view, the host's / at
# /host and this folder at /from): the login runs it through Docker, being in the docker group, which is root in all
# but name, or through `sudo docker` when it is not. Each step checks first and changes nothing when it is done already:
#
#   gVisor    runsc, its shim and its sidecars (gvisor-bin/) from /from/gvisor, checked by deploy.ts against the
#             release's SHA-512, copied to /usr/local/lib/gvisor and named in Docker's daemon.json as the runtime
#             `runsc`; dockerd is told to reload its settings (SIGHUP), which needs no restart, so no container stops
#   the wall  firewall.sh in /usr/local/lib/life-archive, run now and at every boot by its systemd unit
#   the view  Tailscale Serve's /signed-in to the signed-in browser's view on the host's loopback (VIEW_PORT), where the
#             host runs Tailscale: set once, as serving a path needs root; nothing answers it while the view is off
#
# What must run as the host itself (systemctl) runs in its namespaces, through nsenter.
set -eu

FROM=/from
ROOT=/host
HOST_RUN="nsenter -t 1 -m -u -i -n -p --"

# gVisor
if ! cmp -s "$FROM/gvisor/runsc" "$ROOT/usr/local/lib/gvisor/runsc"; then
  mkdir -p "$ROOT/usr/local/lib/gvisor"
  rm -rf "$ROOT/usr/local/lib/gvisor/gvisor-bin"
  cp -a "$FROM/gvisor/runsc" "$FROM/gvisor/containerd-shim-runsc-v1" "$FROM/gvisor/gvisor-bin" "$ROOT/usr/local/lib/gvisor/"
  chown -R 0:0 "$ROOT/usr/local/lib/gvisor"
  chmod -R go-w "$ROOT/usr/local/lib/gvisor"
  echo "gVisor: installed $("$ROOT/usr/local/lib/gvisor/runsc" --version | head -1)"
fi
node -e '
const fs = require("fs");
const file = process.argv[1];
let config = {};
try { config = JSON.parse(fs.readFileSync(file, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; }
if (config.runtimes?.runsc?.path === "/usr/local/lib/gvisor/runsc") process.exit(3);
config.runtimes = { ...(config.runtimes ?? {}), runsc: { path: "/usr/local/lib/gvisor/runsc" } };
fs.writeFileSync(file, JSON.stringify(config, null, 4) + "\n");
' "$ROOT/etc/docker/daemon.json" && {
  $HOST_RUN systemctl kill --signal=HUP docker.service
  echo "gVisor: named in daemon.json; dockerd reloaded its settings"
} || [ $? -eq 3 ]

# the wall
mkdir -p "$ROOT/usr/local/lib/life-archive"
install -o 0 -g 0 -m 755 "$FROM/firewall.sh" "$ROOT/usr/local/lib/life-archive/site-visits-firewall.sh"
install -o 0 -g 0 -m 644 "$FROM/site-visits-firewall.service" "$ROOT/etc/systemd/system/life-archive-site-visits-firewall.service"
$HOST_RUN systemctl daemon-reload
$HOST_RUN systemctl enable --quiet life-archive-site-visits-firewall.service
$HOST_RUN systemctl restart life-archive-site-visits-firewall.service
echo "the wall: in place"

# the view
VIEW_PORT=4681
if $HOST_RUN sh -c 'command -v tailscale' >/dev/null 2>&1; then
  if ! $HOST_RUN tailscale serve status 2>/dev/null | grep -q "/signed-in"; then
    $HOST_RUN tailscale serve --bg --set-path /signed-in "http://127.0.0.1:$VIEW_PORT" >/dev/null
    echo "the view: Tailscale Serve's /signed-in set"
  fi
fi
