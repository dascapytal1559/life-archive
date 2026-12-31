// The site host's deploy (docs/site-host.md), for its command (cli.ts): it puts the files of remote/ on a Linux machine
// reached by ssh, builds its images, makes its networks and the vault's key, and does root's part; and Codex's
// sign-in for the rounds, and what the visits' gate says is deployed:
//
//   deploy <ssh host> [--resolvers <address,address>] [--key <public key file>] [--signed-in-key <file>] [--from <address>]
//        <ssh host> is an alias with an ordinary login (~/.ssh/config), never a restricted key's. It puts the files
//        in the login's ~/hosted/site-visits, fetches gVisor (pinned, checked against its release's SHA-512), builds
//        the images, makes the networks, does what only root may do (remote/install-root.sh: gVisor named in
//        Docker's settings, the networks' wall, Tailscale Serve's path for the view), makes the signed-in set's
//        folders and the vault's key (remote/makeKey.ts: once, never again while it is there; its fingerprint said),
//        and starts its browser. The public resolvers the containers ask (resolvers.ts) are named with --resolvers
//        the first time and kept after. With --key (and --signed-in-key), each key's line in the login's
//        authorized_keys, restricted to its gate, from the address given. Run again, it changes only what changed.
//   round-login <ssh host>
//        signs the rounds' Codex in, in a container of the round's image with its own folder for the sign-in:
//        Codex's device-code sign-in, whose link and code it prints for the owner, and waits.
//   status <ssh host>
//        asks the visits' gate what is deployed.
//
// Each step is said as it runs. Nothing here reads or sends anything of the archive's.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { run, RunFailed } from "../childProcess.ts";
import { expandHome } from "../connectors/lines.ts";
import { resolvConf } from "./resolvers.ts";
import { sshArgs } from "./session.ts";

/** The files of remote/ the host is given, and where under its folder each goes. */
const REMOTE = join(import.meta.dirname, "remote");
/** What the image is built from, sent to the host by each deploy: the Dockerfiles and every file they copy. */
export const IMAGE_FILES = ["Dockerfile", "round.Dockerfile", "chromium-policy.json", "asks.ts", "bridgeCore.ts", "browser.ts", "browserd.ts", "cardFill.ts", "cdp.ts", "frame.ts", "handover.ts", "lock.ts", "login.ts", "makeKey.ts", "outline.ts", "ownerAsks.ts", "roundBridge.ts", "seal.ts", "session.ts", "signIn.ts"];
const ROOT_FILES = ["install-root.sh", "firewall.sh", "site-visits-firewall.service"];

/** Where on the host, from the login's home. */
export const HOST_FOLDER = "hosted/site-visits";
const IMAGE = "life-archive-site-visits:current";
const NETWORK = "life-archive-site-visits";
const BRIDGE = "la-visits";
/** The signed-in set: its browser's container, its walled network to the internet, and the private one its bridge reaches it on. */
const BROWSER = "life-archive-signed-in-browser";
const SIGNED_IN_WEB = "life-archive-signed-in-web";
const SIGNED_IN_BRIDGE = "la-signed-in";
const SIGNED_IN_PRIVATE = "life-archive-signed-in-private";
/** A round's image (round.Dockerfile), and its walled network to the internet, for the model. */
const ROUND_IMAGE = "life-archive-site-round:current";
const ROUND_WEB = "life-archive-round-web";
const ROUND_BRIDGE = "la-round";
/** The view's port on the host's own loopback (signed-in-gate.sh's VIEW_PORT). */
const VIEW_PORT = 4681;

/** gVisor, pinned: the release, and the SHA-512 of its x86-64 archive as the release publishes it. */
export const GVISOR_RELEASE = "20261109.0";
const GVISOR_SHA512 = "1a6b8f74c37b4931ef473f67ec1f601690855bedc52ac709f2fac965c69677aa0426ef44598d8eee1aed72cfdb9df87a2a5f352cb3348880fc61a7732bc10f2a";

/** An ssh alias as the command takes one: nothing a shell would read as more than a word. */
export const ALIAS = /^[A-Za-z0-9._@-]+$/;

const say = (line: string) => Effect.sync(() => console.log(line));

/** A shell script run on `host` by its ordinary login: what it printed. */
const onHost = (host: string, script: string) => Effect.map(run("ssh", ["-o", "BatchMode=yes", host, "sh", "-eus"], { input: script }), (done) => done.stdout.trim());

/** The shell script that fetches gVisor into the host's folder unless it is there, checked against its SHA-512. */
export function gvisorScript(folder: string): string {
  const url = `https://storage.googleapis.com/gvisor/releases/release/${GVISOR_RELEASE}/x86_64/gvisor.tar.bz2`;
  return `d="$HOME/${folder}/gvisor"; mkdir -p "$d"; cd "$d"
[ "$(uname -m)" = x86_64 ] || { echo "gVisor is pinned for x86-64; this host is $(uname -m)" >&2; exit 1; }
if [ "$(cat release 2>/dev/null)" != "${GVISOR_RELEASE}" ]; then
  curl -fsSL -o gvisor.tar.bz2 '${url}'
  echo '${GVISOR_SHA512}  gvisor.tar.bz2' | sha512sum -c --quiet - || { rm -f gvisor.tar.bz2; echo "gVisor's archive is not the one pinned" >&2; exit 1; }
  rm -rf gvisor-bin runsc containerd-shim-runsc-v1
  tar -xjf gvisor.tar.bz2 && rm gvisor.tar.bz2
  echo '${GVISOR_RELEASE}' > release
  echo "gVisor ${GVISOR_RELEASE}: fetched and checked"
fi`;
}

/**
 * The host's authorized_keys line for a key of the archive's machine: its gate alone, from `from` when given. The key
 * file must hold that one key on one line and nothing else, so no second key is let in without the gate.
 */
export function keyLine(home: string, key: string, from: string | null, gate: "gate" | "signed-in-gate" = "gate"): string {
  const lines = key.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length !== 1 || !/^(ssh|ecdsa|sk)-[A-Za-z0-9@.-]+ [A-Za-z0-9+/=]+( [^\n]*)?$/.test(lines[0]!.trim())) {
    throw new Error(`the key file must hold one public key on one line, and holds ${lines.length} line${lines.length === 1 ? "" : "s"}: give the gate's key alone`);
  }
  const options = [...(from ? [`from="${from}"`] : []), "restrict", `command="${home}/${HOST_FOLDER}/${gate}"`];
  return `${options.join(",")} ${lines[0]!.trim()}`;
}

/**
 * The shell script that puts `line` (keyLine's) in the host's authorized_keys as the only line its key has: every other
 * line carrying the same key, whatever its options, taken out first, as OpenSSH lets a key in by any line that has it.
 */
export function keyInstallScript(line: string): string {
  const blob = line.match(/ ((?:ssh|ecdsa|sk)-[A-Za-z0-9@.-]+) ([A-Za-z0-9+/=]+)(?: |$)/)![2]!;
  const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
  return `k="$HOME/.ssh/authorized_keys"; mkdir -p "$HOME/.ssh"; touch "$k"; chmod 600 "$k"
has=$(awk -v b=${quote(blob)} '{ for (i = 1; i <= NF; i++) if ($i == b) { n++; break } } END { print n + 0 }' "$k")
if [ "$has" = 1 ] && grep -qxF ${quote(line)} "$k"; then echo "the key: there already"; else
  awk -v b=${quote(blob)} '{ for (i = 1; i <= NF; i++) if ($i == b) next; print }' "$k" > "$k.new" && echo ${quote(line)} >> "$k.new" && chmod 600 "$k.new" && mv "$k.new" "$k" && echo "the key: added, for the gate alone"
fi`;
}

/** What the browser's container is run with, by number: one run with another is made again (signedInScript). */
const BROWSER_RUN = "2";

/**
 * The shell script that sets the signed-in set up on the host: its folders, each its user's alone (the profile the
 * browser's, the vault's key the bridges', the forwarder's token the browser's and the bridges' through their group
 * and nobody else's on the host, the downloads both's through their group; a round's folder its bridge's and the
 * login's, never the round's; Codex's sign-in the round's), made by a one-off container as root; the forwarder's
 * token, made once (32 random bytes, in hex); and the browser's container, made again when the image it runs is not
 * the current one, or it was run otherwise than BROWSER_RUN says (the profile kept), on both its networks from the
 * start (gVisor cannot take a network into a container already running), told each one's subnet, so its forwarder
 * listens on the private network alone and its view on the walled one alone (browserd.ts).
 */
export function signedInScript(folder: string): string {
  return `h="$HOME/${folder}"
docker run --rm --network none --user 0 --entrypoint sh -e LOGIN_GROUP="$(id -g)" -v "$h:/h" ${IMAGE} -c '
mkdir -p /h/profile /h/downloads/round /h/vault /h/forwarder /h/round/locked /h/round-codex
rm -rf /h/secrets
[ -s /h/forwarder/token ] || od -An -N32 -tx1 /dev/urandom | tr -d " \\n" > /h/forwarder/token
chown 0:1483 /h/forwarder && chmod 750 /h/forwarder
chown 1481:1483 /h/forwarder/token && chmod 440 /h/forwarder/token
chown 1481:1483 /h/profile && chmod 700 /h/profile
chown 1481:1483 /h/downloads /h/downloads/round && chmod 2770 /h/downloads /h/downloads/round
chown 1482:1483 /h/vault && chmod 711 /h/vault
chown 1482:$LOGIN_GROUP /h/round /h/round/locked && chmod 2770 /h/round /h/round/locked
chown 1484:1484 /h/round-codex && chmod 700 /h/round-codex'
# The vault's key: made once, as the bridges' user, never made again while it is there (remote/makeKey.ts).
docker run --rm --network none --read-only --cap-drop ALL --user 1482:1483 --mount type=bind,src="$h/vault",dst=/vault --entrypoint node ${IMAGE} --disable-warning=ExperimentalWarning /app/makeKey.ts /vault
want="$(docker image inspect -f '{{.Id}}' ${IMAGE}) ${BROWSER_RUN}"
have=$(docker inspect -f '{{.Image}} {{index .Config.Labels "life-archive.browser-run"}}' ${BROWSER} 2>/dev/null || true)
if [ "$want" != "$have" ]; then
  # Stopped gently first, so its Chromium quits and the profile saves its sign-ins.
  docker stop -t 30 ${BROWSER} >/dev/null 2>&1 || true
  docker rm -f ${BROWSER} >/dev/null 2>&1 || true
  zone=$(readlink /etc/localtime 2>/dev/null | sed -n 's#^.*/zoneinfo/##p')
  subnet() { docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' "$1"; }
  docker run -d --name ${BROWSER} --hostname ${BROWSER} --restart unless-stopped --stop-timeout 30 --runtime=runsc --network ${SIGNED_IN_WEB} --network ${SIGNED_IN_PRIVATE} \
    --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 1481:1483 \
    --mount type=bind,src="$h/resolv.conf",dst=/etc/resolv.conf,readonly \
    --mount type=bind,src="$h/profile",dst=/profile --mount type=bind,src="$h/downloads",dst=/downloads \
    --mount type=bind,src="$h/forwarder",dst=/forwarder,readonly \
    --tmpfs /tmp:rw,exec,size=512m,mode=1777 --shm-size 1g --memory 3g --memory-swap 3g --pids-limit 1024 \
    -p 127.0.0.1:${VIEW_PORT}:6080 -e TZ="\${zone:-UTC}" -e HOME=/profile \
    -e SITE_PRIVATE_SUBNET="$(subnet ${SIGNED_IN_PRIVATE})" -e SITE_WEB_SUBNET="$(subnet ${SIGNED_IN_WEB})" \
    --label life-archive.signed-in=1 --label life-archive.browser-run=${BROWSER_RUN} \
    ${IMAGE} node --disable-warning=ExperimentalWarning /app/browserd.ts >/dev/null
  echo "the signed-in browser: started on the current image"
fi`;
}

export const deploy = (host: string, resolvers: string[] | null, keyFile: string | null, signedInKeyFile: string | null, from: string | null) =>
  Effect.gen(function* () {
    // The resolvers first: named now, or kept from an earlier deploy; with neither, nothing is changed.
    const kept = yield* onHost(host, `[ -s "$HOME/${HOST_FOLDER}/resolv.conf" ] && echo kept || true`);
    if (!resolvers && kept !== "kept") {
      return yield* new RunFailed({ message: "name the public resolvers the containers ask, once: --resolvers <address,address> (docs/site-host.md)" });
    }
    yield* say(`site host ${host}: files`);
    // $0 the host, $1 remote/, the rest the files: one tar across the ssh, with none of macOS's ._ files of attributes.
    yield* run("sh", ["-c", `cd "$1" && shift && tar -cf - "$@" | ssh -o BatchMode=yes "$0" 'mkdir -p "$HOME/${HOST_FOLDER}/image" && tar -C "$HOME/${HOST_FOLDER}" -xf -'`, host, REMOTE, "gate.sh", "signed-in-gate.sh", ...ROOT_FILES, ...IMAGE_FILES], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
    yield* onHost(
      host,
      `cd "$HOME/${HOST_FOLDER}"; mv gate.sh gate; mv signed-in-gate.sh signed-in-gate; rm -f set-password; chmod 755 gate signed-in-gate install-root.sh firewall.sh; for f in ${IMAGE_FILES.join(" ")}; do mv "$f" image/; done`,
    );
    if (resolvers) {
      yield* run("ssh", ["-o", "BatchMode=yes", host, `cat > "$HOME/${HOST_FOLDER}/resolv.conf"`], { input: resolvConf(resolvers) });
      yield* say(`the resolvers: ${resolvers.length} named`);
    }
    const fetched = yield* onHost(host, gvisorScript(HOST_FOLDER));
    if (fetched) yield* say(fetched);
    yield* say("the image: building");
    // The image it replaces is left with no name: removed, and only an image of this one's label (never another's).
    yield* onHost(host, `docker build -q -t ${IMAGE} "$HOME/${HOST_FOLDER}/image" >/dev/null
docker build -q -t ${ROUND_IMAGE} -f "$HOME/${HOST_FOLDER}/image/round.Dockerfile" "$HOME/${HOST_FOLDER}/image" >/dev/null
docker image prune -f --filter label=life-archive.site-visits >/dev/null`);
    yield* onHost(host, `docker network inspect ${NETWORK} >/dev/null 2>&1 || docker network create --driver bridge -o com.docker.network.bridge.name=${BRIDGE} ${NETWORK} >/dev/null
docker network inspect ${SIGNED_IN_WEB} >/dev/null 2>&1 || docker network create --driver bridge -o com.docker.network.bridge.name=${SIGNED_IN_BRIDGE} ${SIGNED_IN_WEB} >/dev/null
docker network inspect ${SIGNED_IN_PRIVATE} >/dev/null 2>&1 || docker network create --driver bridge --internal ${SIGNED_IN_PRIVATE} >/dev/null
docker network inspect ${ROUND_WEB} >/dev/null 2>&1 || docker network create --driver bridge -o com.docker.network.bridge.name=${ROUND_BRIDGE} ${ROUND_WEB} >/dev/null`);
    yield* say("root's part: gVisor and the wall");
    const rooted = yield* onHost(
      host,
      `docker=docker; id -nG | grep -qw docker || docker="sudo -n docker"
$docker run --rm --privileged --pid=host --network host --user 0 -v /:/host -v "$HOME/${HOST_FOLDER}:/from:ro" --entrypoint sh ${IMAGE} /from/install-root.sh`,
    );
    if (rooted) yield* say(rooted);
    yield* say("the signed-in set: its folders and its browser");
    const signedIn = yield* onHost(host, signedInScript(HOST_FOLDER));
    if (signedIn) yield* say(signedIn);
    for (const [file, gate] of [[keyFile, "gate"], [signedInKeyFile, "signed-in-gate"]] as const) {
      if (!file) continue;
      const home = yield* onHost(host, 'printf %s "$HOME"');
      const line = yield* Effect.try({ try: () => keyLine(home, readFileSync(expandHome(file), "utf8"), from, gate), catch: (error) => new RunFailed({ message: (error as Error).message }) });
      const added = yield* onHost(host, keyInstallScript(line));
      yield* say(added);
    }
    yield* say(`site host ${host}: deployed`);
  });

/** Codex's device-code sign-in for the rounds, in the round's image and folder: its link and code printed here, waited for. */
export const roundLogin = (host: string) =>
  Effect.gen(function* () {
    const script = `h="$HOME/${HOST_FOLDER}"; exec docker run --rm -i --runtime=runsc --network ${ROUND_WEB} --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 1484:1484 --mount type=bind,src="$h/resolv.conf",dst=/etc/resolv.conf,readonly --mount type=bind,src="$h/round-codex",dst=/codex --tmpfs /tmp:rw,size=64m ${ROUND_IMAGE} login --device-auth`;
    const done = yield* Effect.callback<number>((resume) => {
      const child = spawn("ssh", ["-o", "BatchMode=yes", host, script], { stdio: ["ignore", "inherit", "inherit"] });
      child.once("close", (code) => resume(Effect.succeed(code ?? 1)));
    });
    if (done !== 0) return yield* new RunFailed({ message: `Codex's sign-in ended with exit ${done}` });
    yield* say("the rounds' Codex: signed in");
  });

export const status = (host: string) =>
  Effect.gen(function* () {
    const said = yield* run("ssh", [...sshArgs(host), "status"]);
    yield* say(said.stdout.trim());
  });
