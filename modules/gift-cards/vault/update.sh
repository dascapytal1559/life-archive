#!/bin/sh
# Run by deploy.sh on the NAS. The app directory itself is a bind mount: replace its contents,
# not the directory, and leave the socket, member file and all container settings alone.
set -eu
DIR=$(pwd -P)
export PATH="$(dirname "$DIR")/.qpkg/container-station/bin:$PATH" DOCKER_CONFIG="$DIR/.docker"
app=gift-cards-vault
files='server.py store.py agents.py backup.py merchants.json install.sh restore.sh origin web'
test -s .deploy/web/index.html && test -s .deploy/origin || exit 1
chmod -R a+rX .deploy
origin=$(cat .deploy/origin)
health() {
  curl -q -fsS --max-time 5 --retry 4 --retry-all-errors --retry-max-time 20 "$origin/gift-cards/health" >/dev/null
}

if [ "$1" = install ]; then
  # Never initialise in place of an existing store, including one whose container is down.
  test ! -e "$DIR-store" && test ! -e "$DIR-backups" && test ! -e server.py || exit 1
  for file in $files; do mv ".deploy/$file" .; done
  sh install.sh
  health
  rm -rf .deploy
  exit 0
fi

# A previous or incomplete deployment must not be confused with this one.
trap 'rm -rf .deploy' EXIT
test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app"}}{{.Source}}{{end}}{{end}}' "$app")" = "$DIR"
health
docker exec -i -w /app "$app" python -B - < .deploy/before_deploy.py
mkdir .deploy/old
rollback() {
  trap - EXIT
  echo 'Deploy failed; restoring the previous code. Protected before-deploy backup retained.' >&2
  for file in .deploy/old/*; do
    test -e "$file" || continue
    rm -rf "${file##*/}"
    mv "$file" .
  done
  docker restart "$app" >/dev/null
  health
  rm -rf .deploy
}
trap rollback EXIT
for file in $files; do
  if [ -e "$file" ]; then mv "$file" .deploy/old/; fi
  mv ".deploy/$file" .
done
docker restart "$app" >/dev/null
health
trap - EXIT
rm -rf .deploy
docker exec "$app" python -B -c 'import shutil; shutil.rmtree("/backups/before-deploy")'
echo 'Vault restarted; health passed. Temporary deployment backup removed.'
