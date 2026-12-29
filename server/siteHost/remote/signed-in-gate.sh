#!/bin/sh
# The one thing this Mac's signed-in key may run on the site host: its line in authorized_keys is
# `restrict,command="<this file>"`, so whatever the Mac asks for arrives here as SSH_ORIGINAL_COMMAND and nothing else
# runs. The signed-in set (docs/site-host.md's "The signed-in set"):
#
#   session      a bridge to the browser (session.ts, signed in): a container of its own for this ssh, on the set's
#                private network alone (no internet), with the vault's key (vault/, read only), which opens the logins
#                the archive's machine hands it sealed, the browser forwarder's token (forwarder/, read only), and the
#                downloads folder the browser shares; one at a time (a
#                new one waits up to 30 s for the last to close, holding session.lock while it runs), and none while a
#                round's bridge runs
#   vault key    the public half of the vault's key, which the archive's machine seals logins to
#   status       the browser's container, the image, and whether the view is on
#   view on|off  the browser's view (browserd.ts) on or off: Tailscale Serve's /signed-in leads to it (set once by the
#                deploy, install-root.sh), so while it is on the owner signs in, or clears a site's question, from his
#                own devices, and while it is off nothing answers there. Each `view on` makes the view a new password,
#                handed to the browser's container and printed in the link (after its #, so it never leaves his
#                device; noVNC reads it there, and asks for it when a link lacks it); a `view on` while it is on
#                switches it on again with the new one
#
# A round (docs/site-host.md's "Rounds"): a model run in a container of its own, reaching the browser only through its
# bridge (roundBridge.ts), which follows the rules its job wrote in round/round.json:
#
#   round start <id> <model>   the round's bridge and the round itself (round.Dockerfile: `codex exec`, its playbook,
#                round/PLAYBOOK.md, as its prompt), while no session nor round has the browser: it holds session.lock
#                while it checks and starts its bridge. The round's logins,
#                sealed, come on this ssh's stdin (one JSON line each) and go into the bridge's memory (handover.ts),
#                never onto a disk. The round and its bridge
#                share a network of the round's own, made for it; the bridge is also on the browser's private network,
#                which holds the bridges and nothing else, so the round reaches its bridge and never the browser's
#                DevTools; the bridge answers only the round's token, made here for it and handed to the round and its
#                bridge alone, so no page in the browser drives it. Before the round starts, a probe on the round's
#                network must fail to reach the browser's forwarder and must reach the bridge; else the round is refused
#   round runs   each round still kept: its id, running or exited, and its exit code; a bridge whose round has
#                ended is stopped, and only the newest rounds' containers kept, each removed with its network
#   round read <file> | round write <file>   a file of the round's folder (plan.json, settings.json, events.jsonl,
#                fills.jsonl, PLAYBOOK.md, round.json, receiver.pem), written from this ssh's stdin
#   round fetch <name> | round remove <name>   a download the bridge locked (round/locked/<name>.locked), sent
#                whole on this ssh's stdout; removed once the archive's machine has it
#
# The browser's container itself (browserd.ts) is the deploy's to run (deploy.ts). Written by npm run site-host --
# deploy (server/siteHost/deploy.ts).
set -eu

HERE=$(dirname "$(readlink -f "$0")")
IMAGE=life-archive-site-visits:current
BROWSER=life-archive-signed-in-browser
PRIVATE=life-archive-signed-in-private
VIEW_PORT=4681
ROUND_IMAGE=life-archive-site-round:current
ROUND_WEB=life-archive-round-web
ROUNDS_KEPT=5

running() { docker ps -q --filter "label=$1" | grep -q .; }

case "${SSH_ORIGINAL_COMMAND:-}" in
  session)
    address=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$PRIVATE\").IPAddress}}" "$BROWSER" 2>/dev/null || true)
    [ -n "$address" ] || { echo "signed-in: the browser's container is not running" >&2; exit 3; }
    # One session at a time: one just ended may still be closing, so a new one waits up to 30 s for it.
    exec 9>"$HERE/session.lock"
    flock -w 30 9 || { echo "signed-in: another session is still using the browser" >&2; exit 4; }
    ! running life-archive.round-bridge || { echo "signed-in: a round has the browser: the next check looks" >&2; exit 4; }
    exec docker run --rm -i --runtime=runsc --network "$PRIVATE" \
      --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 1482:1483 \
      --mount type=bind,src="$HERE/vault",dst=/vault,readonly \
      --mount type=bind,src="$HERE/forwarder",dst=/forwarder,readonly \
      --mount type=bind,src="$HERE/downloads",dst=/downloads \
      --tmpfs /tmp:rw,size=64m,mode=1777 --memory 512m --memory-swap 512m --pids-limit 128 \
      -e SITE_BROWSER="$address:9223" -e SITE_BRIDGE_KEY=/vault/bridge.key -e SITE_WORK=/downloads \
      --label life-archive.signed-in-session=1 --log-driver none "$IMAGE"
    ;;
  status)
    docker inspect -f 'browser {{.State.Status}} since {{.State.StartedAt}}' "$BROWSER" 2>/dev/null || echo "browser not running"
    docker image inspect --format 'image {{.Id}} {{.Created}}' "$IMAGE"
    docker exec "$BROWSER" test -e /tmp/view.on 2>/dev/null && echo "view on" || echo "view off"
    ;;
  "view on")
    # Eight characters, as many as VNC's own password check reads.
    password=$(head -c 6 /dev/urandom | base64 | tr '+/' '-_')
    printf '%s\n' "$password" | docker exec -i "$BROWSER" sh -c 'umask 077 && cat > /tmp/view.pass'
    docker kill -s USR1 "$BROWSER" >/dev/null
    echo "view on: https://$(tailscale status --json | sed -n 's/.*"DNSName": *"\([^"]*\)\.".*/\1/p' | head -1)/signed-in/vnc.html?autoconnect=1&resize=scale&path=signed-in/websockify#password=$password"
    ;;
  "view off")
    docker kill -s USR2 "$BROWSER" >/dev/null
    echo "view off"
    ;;
  "round start "*)
    logins=$(cat)
    set -- ${SSH_ORIGINAL_COMMAND#round start }
    round=${1:-}
    model=${2:-}
    echo "$round" | grep -Eq '^round-[0-9a-f]{12}$' || { echo "round: a round's id is round-<12 hex digits>" >&2; exit 2; }
    echo "$model" | grep -Eq '^[A-Za-z0-9._-]{1,40}$' || { echo "round: a model's name is letters, digits, dots and dashes" >&2; exit 2; }
    exec 9>"$HERE/session.lock"
    flock -w 30 9 || { echo "round: a session has the browser" >&2; exit 4; }
    ! running life-archive.round-bridge || { echo "round: a round is still running" >&2; exit 4; }
    ! running life-archive.signed-in-session=1 || { echo "round: a session has the browser" >&2; exit 4; }
    [ -s "$HERE/round/PLAYBOOK.md" ] && [ -s "$HERE/round/round.json" ] && [ -s "$HERE/round/receiver.pem" ] || { echo "round: its folder has no playbook, rules or receiver's key: set it up first" >&2; exit 3; }
    address=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$PRIVATE\").IPAddress}}" "$BROWSER" 2>/dev/null || true)
    [ -n "$address" ] || { echo "round: the browser's container is not running" >&2; exit 3; }
    net="la-round-net-$round"
    token=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
    docker network create --driver bridge --internal --label life-archive.round-net="$round" "$net" >/dev/null
    docker run -d --rm --name "la-round-bridge-$round" --runtime=runsc --network "$PRIVATE" --network "$net" \
      --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 1482:1483 \
      --mount type=bind,src="$HERE/vault",dst=/vault,readonly \
      --mount type=bind,src="$HERE/forwarder",dst=/forwarder,readonly \
      --mount type=bind,src="$HERE/downloads/round",dst=/downloads/round \
      --mount type=bind,src="$HERE/round",dst=/state --mount type=bind,src="$HERE/round/locked",dst=/locked \
      --tmpfs /tmp:rw,size=64m,mode=1777 --memory 512m --memory-swap 512m --pids-limit 128 \
      -e SITE_BROWSER="$address:9223" -e SITE_BRIDGE_KEY=/vault/bridge.key -e ROUND_TOKEN="$token" \
      --label life-archive.round-bridge="$round" "$IMAGE" node --disable-warning=ExperimentalWarning /app/roundBridge.ts >/dev/null
    exec 9>&-
    bridge=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$net\").IPAddress}}" "la-round-bridge-$round")
    probe() { docker run --rm --runtime=runsc --network "$net" --read-only --cap-drop ALL --user 1484:1484 --entrypoint curl "$IMAGE" -s -m 3 -o /dev/null "$1"; }
    for i in 1 2 3 4 5 6 7 8 9 10; do probe "http://$bridge:8840/health" && break; sleep 1; done
    if probe "http://$address:9223/json/version" || ! probe "http://$bridge:8840/health"; then
      docker stop -t 5 "la-round-bridge-$round" >/dev/null 2>&1 || true
      docker network rm "$net" >/dev/null 2>&1 || true
      echo "round: refused: the round's network would reach the browser's DevTools, or not its bridge" >&2
      exit 5
    fi
    printf '%s' "$logins" | docker exec -i "la-round-bridge-$round" node --disable-warning=ExperimentalWarning /app/handover.ts >/dev/null
    docker run -d --name "la-round-$round" --runtime=runsc --network "$ROUND_WEB" --network "$net" \
      --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 1484:1484 \
      --mount type=bind,src="$HERE/resolv.conf",dst=/etc/resolv.conf,readonly \
      --mount type=bind,src="$HERE/round-codex",dst=/codex \
      --tmpfs /tmp:rw,size=256m,mode=1777 --tmpfs /work:rw,size=256m,mode=1777 --memory 2g --memory-swap 2g --pids-limit 256 \
      -e ROUND_BRIDGE_TOKEN="$token" \
      --label life-archive.export-round="$round" "$ROUND_IMAGE" exec -m "$model" --skip-git-repo-check -s danger-full-access \
      -c 'approval_policy="never"' -c "mcp_servers.bridge.url=\"http://$bridge:8840/mcp\"" -c 'mcp_servers.bridge.bearer_token_env_var="ROUND_BRIDGE_TOKEN"' \
      "$(cat "$HERE/round/PLAYBOOK.md")" >/dev/null
    echo "la-round-$round"
    ;;
  "vault key")
    cat "$HERE/vault/bridge.pub"
    ;;
  "round runs")
    docker ps -a --filter label=life-archive.export-round --format '{{.Names}}' | while read -r name; do
      echo "$name $(docker inspect -f '{{.State.Status}} {{.State.ExitCode}} {{.Created}}' "$name")"
    done
    # A bridge outlives its round only while the round runs: one whose round has ended, or is gone, is stopped.
    docker ps --filter label=life-archive.round-bridge --format '{{.Names}}' | while read -r bridge; do
      round=${bridge#la-round-bridge-}
      [ "$(docker inspect -f '{{.State.Status}}' "la-round-$round" 2>/dev/null)" = running ] || docker stop -t 5 "$bridge" >/dev/null 2>&1 || true
    done
    docker ps -a --filter label=life-archive.export-round --filter status=exited --format '{{.CreatedAt}}|{{.Names}}' | sort -r | tail -n +$((ROUNDS_KEPT + 1)) | cut -d'|' -f2 | xargs -r docker rm >/dev/null
    # A round's network goes with its round's container, once its bridge has stopped.
    docker network ls -q --filter label=life-archive.round-net | while read -r id; do
      round=$(docker network inspect -f '{{index .Labels "life-archive.round-net"}}' "$id")
      docker inspect "la-round-$round" >/dev/null 2>&1 || docker inspect "la-round-bridge-$round" >/dev/null 2>&1 || docker network rm "$id" >/dev/null 2>&1 || true
    done
    ;;
  "round read "* | "round write "*)
    file=${SSH_ORIGINAL_COMMAND#round * }
    case "$file" in plan.json | settings.json | events.jsonl | fills.jsonl | PLAYBOOK.md | round.json | receiver.pem) ;; *) echo "round: there is no file '$file' of a round's" >&2; exit 2 ;; esac
    case "$SSH_ORIGINAL_COMMAND" in
      "round read "*) [ ! -e "$HERE/round/$file" ] || cat "$HERE/round/$file" ;;
      *) cat > "$HERE/round/$file.new" && mv "$HERE/round/$file.new" "$HERE/round/$file" ;;
    esac
    ;;
  "round fetch "* | "round remove "*)
    name=${SSH_ORIGINAL_COMMAND#round * }
    echo "$name" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$' || { echo "round: '$name' is no download's name" >&2; exit 2; }
    case "$SSH_ORIGINAL_COMMAND" in
      "round fetch "*) exec cat "$HERE/round/locked/$name.locked" ;;
      *) rm -f "$HERE/round/locked/$name.locked" ;;
    esac
    ;;
  *)
    echo "signed-in: there is no request '${SSH_ORIGINAL_COMMAND:-}'" >&2
    exit 2
    ;;
esac
