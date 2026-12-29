#!/bin/sh
# Run from a Life Archive checkout. Only this allowlist and the built page leave it, never its settings.
set -eu
mode=${1:-update}
case "$mode" in update|install) ;; *) echo 'expected update or install' >&2; exit 1 ;; esac
setting() {
  node --env-file-if-exists=.env.local -p 'process.env[process.argv[1]] ?? ""' "$1"
}
host=$(setting GIFT_CARDS_NAS)
dir=$(setting GIFT_CARDS_DIR)
url=$(setting GIFT_CARDS_URL)
# SSH hands the command to a remote shell. Only a plain alias and an absolute app path are accepted.
case "$host" in ''|-*|*[!a-zA-Z0-9._-]*) echo 'set GIFT_CARDS_NAS to the SSH alias' >&2; exit 1 ;; esac
case "$dir" in *[!a-zA-Z0-9_./-]*|*/../*) exit 1 ;; /*/gift-cards) ;; *) echo 'set GIFT_CARDS_DIR to the absolute gift-cards directory' >&2; exit 1 ;; esac
origin=${url%/}
origin=${origin%/gift-cards}
node -e 'if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net\/gift-cards\/?$/.test(process.argv[1])) throw Error("expected a Tailscale Serve GIFT_CARDS_URL ending in /gift-cards/")' "$url"
cd "$(dirname "$0")"
(cd .. && npm run build:vault)

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp server.py store.py agents.py backup.py merchants.json install.sh restore.sh update.sh before_deploy.py "$stage/"
printf '%s\n' "$origin" > "$stage/origin"
cp -R web/node_modules/.vault-web "$stage/web"
# Finish the archive before opening SSH. Neither macOS sidecars nor the build machine's extended
# attributes belong in the release; the NAS tar cannot read Apple's provenance headers.
COPYFILE_DISABLE=1 tar --no-xattrs -C "$stage" -cf "$stage/release.tar" server.py store.py agents.py backup.py merchants.json install.sh restore.sh update.sh before_deploy.py origin web
ssh -o BatchMode=yes "$host" "set -e; cd '$dir'; mkdir .deploy; tar -xf - -C .deploy; sh .deploy/update.sh $mode" < "$stage/release.tar"
