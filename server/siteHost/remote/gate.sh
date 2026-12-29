#!/bin/sh
# The one thing this Mac's site-visits key may run on the site host: its line in authorized_keys is
# `restrict,command="<this file>"`, so whatever the Mac asks for arrives here as SSH_ORIGINAL_COMMAND and nothing else
# runs. Two requests:
#
#   session   a session's container (session.ts), on this ssh's stdin and stdout until either side ends; then the
#             container is removed with its work folder (an anonymous volume) and everything a visit left in it
#   status    what is deployed, for npm run site-host -- status: the image, the runtimes, the sessions running
#
# The container: gVisor's runtime (a kernel of its own between it and the host), a read-only root, no capabilities, no
# new privileges, a user of its own (the image's), a network of its own that reaches the public internet alone
# (firewall.sh), and limits on its memory and processes. It asks public resolvers for names, from the resolv.conf
# beside this, written by the deploy from the resolvers its owner named (../resolvers.ts; the one file of the host's it
# mounts, read only): Docker's own resolver for a network of its own cannot
# be reached under gVisor, and the host's would answer for the tailnet's names too. /tmp may run what is put there:
# yt-dlp's Linux build unpacks itself into it.
# Written by npm run site-host -- deploy (server/siteHost/deploy.ts).
set -eu

HERE=$(dirname "$(readlink -f "$0")")
IMAGE=life-archive-site-visits:current
NETWORK=life-archive-site-visits

case "${SSH_ORIGINAL_COMMAND:-}" in
  session)
    zone=$(readlink /etc/localtime 2>/dev/null | sed -n 's#^.*/zoneinfo/##p')
    exec docker run --rm -i --runtime=runsc --network "$NETWORK" \
      --read-only --cap-drop ALL --security-opt no-new-privileges=true \
      --mount type=bind,src="$HERE/resolv.conf",dst=/etc/resolv.conf,readonly \
      --mount type=volume,dst=/work --tmpfs /tmp:rw,exec,size=512m,mode=1777 \
      --memory 3g --memory-swap 3g --pids-limit 512 --shm-size 512m \
      --label life-archive.site-visit=1 -e TZ="${zone:-UTC}" \
      --log-driver none "$IMAGE"
    ;;
  status)
    docker image inspect --format 'image {{.Id}} {{.Created}}' "$IMAGE"
    docker info --format 'runtimes {{range $name, $_ := .Runtimes}}{{$name}} {{end}}'
    docker ps --filter label=life-archive.site-visit=1 --format 'session {{.Names}} {{.RunningFor}}'
    ;;
  *)
    echo "site-visits: there is no request '${SSH_ORIGINAL_COMMAND:-}'" >&2
    exit 2
    ;;
esac
