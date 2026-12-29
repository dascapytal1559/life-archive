// The signed-in gate (signed-in-gate.sh), run as the site host runs it: a copy in a temporary folder, the request in
// SSH_ORIGINAL_COMMAND, and docker, flock and tailscale stood in for by scripts on PATH that note each call and answer as the
// case sets. No host, no container, no network. The live check of the same is the gate's own probe, on the host.

import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const scratch = mkdtempSync(join(tmpdir(), "signed-in-gate-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const DOCKER = `#!/bin/sh
printf 'docker %s\\n' "$*" >> "$STUB_LOG"
case "$1" in
  ps)
    case "$*" in
      *round-bridge*) [ -z "\${STUB_ROUND:-}" ] || echo made-up-bridge ;;
      *signed-in-session*) [ -z "\${STUB_SESSION:-}" ] || echo made-up-session ;;
    esac ;;
  inspect)
    case "$*" in
      *la-round-net-*) echo 172.20.0.2 ;;
      *State*) echo "browser running since 2026-11-26T00:00:00Z" ;;
      *life-archive-signed-in-browser*) echo 10.0.0.2 ;;
    esac ;;
  image) echo "image sha256:made-up 2026-11-26" ;;
  exec)
    case "$*" in
      *"test -e /tmp/view.on"*) [ -n "\${STUB_VIEW_ON:-}" ] || exit 1 ;;
      *"cat > /tmp/view.pass"*) printf 'handed %s\n' "$(cat)" >> "$STUB_LOG" ;;
    esac ;;
  run)
    case "$*" in
      *"--entrypoint curl"*:9223/*) [ -n "\${STUB_DEVTOOLS_OPEN:-}" ] || exit 7 ;;
    esac ;;
esac
exit 0
`;
const TAILSCALE = `#!/bin/sh
echo '{"Self": {"DNSName": "made-up-host.example.ts.net."}}'
`;
const FLOCK = `#!/bin/sh
printf 'flock %s\\n' "$*" >> "$STUB_LOG"
exit "\${STUB_FLOCK:-0}"
`;

/** The gate asked `request` on a fresh made-up site host, its stand-ins set by `stubs`: its exit code, what it said and the calls it made, in order. */
function gate(request: string, stubs: Record<string, string> = {}) {
  const host = mkdtempSync(join(scratch, "host-"));
  const bin = join(host, "bin");
  mkdirSync(bin);
  for (const [name, script] of Object.entries({ docker: DOCKER, flock: FLOCK, tailscale: TAILSCALE })) {
    writeFileSync(join(bin, name), script);
    chmodSync(join(bin, name), 0o755);
  }
  const script = join(host, "signed-in-gate.sh");
  copyFileSync(join(import.meta.dirname, "signed-in-gate.sh"), script);
  mkdirSync(join(host, "round", "locked"), { recursive: true });
  for (const file of ["PLAYBOOK.md", "round.json", "receiver.pem"]) writeFileSync(join(host, "round", file), `made-up ${file}\n`);
  const log = join(host, "calls.log");
  writeFileSync(log, "");
  const ran = spawnSync("/bin/sh", [script], {
    encoding: "utf8",
    input: "",
    timeout: 20_000,
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: host, SSH_ORIGINAL_COMMAND: request, STUB_LOG: log, ...stubs },
  });
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr, calls };
}

const at = (calls: string[], test: (call: string) => boolean) => calls.findIndex(test);
const ROUND = "round start round-0123456789ab made-up-model";

describe("a session on the signed-in gate", () => {
  it("starts its bridge on the browser's private network, holding the session lock", () => {
    const { status, calls } = gate("session");
    expect(status).toBe(0);
    const run = calls.find((call) => call.startsWith("docker run --rm -i"));
    expect(run).toContain("--network life-archive-signed-in-private");
    expect(run).toContain("SITE_BROWSER=10.0.0.2:9223");
    expect(run).toMatch(/--mount type=bind,src=\S+\/forwarder,dst=\/forwarder,readonly/);
    expect(at(calls, (call) => call.startsWith("flock -w 30 9"))).toBeLessThan(at(calls, (call) => call === run));
  });

  it("is refused while a round's bridge runs, looking only once it holds the session lock", () => {
    const { status, stderr, calls } = gate("session", { STUB_ROUND: "1" });
    expect(status).toBe(4);
    expect(stderr).toContain("a round has the browser");
    expect(at(calls, (call) => call.startsWith("flock"))).toBeGreaterThanOrEqual(0);
    expect(at(calls, (call) => call.startsWith("flock"))).toBeLessThan(at(calls, (call) => call.includes("label=life-archive.round-bridge")));
    expect(calls.some((call) => call.startsWith("docker run"))).toBe(false);
  });

  it("is refused while another session holds the lock", () => {
    const { status, stderr, calls } = gate("session", { STUB_FLOCK: "1" });
    expect(status).toBe(4);
    expect(stderr).toContain("another session is still using the browser");
    expect(calls.some((call) => call.startsWith("docker run"))).toBe(false);
  });
});

describe("a round on the signed-in gate", () => {
  it("is refused while another round runs, looking only once it holds the session lock", () => {
    const { status, stderr, calls } = gate(ROUND, { STUB_ROUND: "1" });
    expect(status).toBe(4);
    expect(stderr).toContain("a round is still running");
    expect(at(calls, (call) => call.startsWith("flock -w 30 9"))).toBeGreaterThanOrEqual(0);
    expect(at(calls, (call) => call.startsWith("flock"))).toBeLessThan(at(calls, (call) => call.includes("label=life-archive.round-bridge")));
    expect(calls.some((call) => call.startsWith("docker network create") || call.startsWith("docker run"))).toBe(false);
  });

  it("is refused while a session runs, or holds the session lock", () => {
    for (const stubs of [{ STUB_SESSION: "1" }, { STUB_FLOCK: "1" }] as Array<Record<string, string>>) {
      const { status, stderr, calls } = gate(ROUND, stubs);
      expect(status, JSON.stringify(stubs)).toBe(4);
      expect(stderr).toContain("a session has the browser");
      expect(calls.some((call) => call.startsWith("docker network create") || call.startsWith("docker run"))).toBe(false);
    }
  });

  it("starts its bridge on its own network and the browser's, hands its logins over, probes, then starts the round off the browser's network, the two sharing one token", () => {
    const { status, stdout, calls } = gate(ROUND);
    expect(status).toBe(0);
    expect(stdout.trim()).toBe("la-round-round-0123456789ab");
    const bridge = at(calls, (call) => call.includes("--name la-round-bridge-round-0123456789ab"));
    const devtools = at(calls, (call) => call.includes("--entrypoint curl") && call.includes("http://10.0.0.2:9223/json/version"));
    const handover = at(calls, (call) => call.startsWith("docker exec -i la-round-bridge-round-0123456789ab") && call.includes("/app/handover.ts"));
    const round = at(calls, (call) => call.includes("--name la-round-round-0123456789ab"));
    expect([bridge, devtools, handover, round].every((index) => index >= 0)).toBe(true);
    expect(at(calls, (call) => call.startsWith("flock -w 30 9"))).toBeLessThan(bridge);
    expect(bridge).toBeLessThan(devtools);
    expect(devtools).toBeLessThan(handover);
    expect(handover).toBeLessThan(round);
    expect(calls[bridge]).toContain("--network life-archive-signed-in-private --network la-round-net-round-0123456789ab");
    expect(calls[bridge]).toMatch(/--mount type=bind,src=\S+\/forwarder,dst=\/forwarder,readonly/);
    expect(calls[round]).not.toContain("forwarder");
    expect(calls[round]).toContain("--network life-archive-round-web --network la-round-net-round-0123456789ab");
    expect(calls[round]).not.toContain("life-archive-signed-in-private");
    expect(calls.some((call) => call.startsWith("docker network connect"))).toBe(false);
    const bridgeToken = calls[bridge].match(/ROUND_TOKEN=([0-9a-f]+)/)?.[1];
    expect(bridgeToken).toMatch(/^[0-9a-f]{64}$/);
    expect(calls[round]).toContain(`ROUND_BRIDGE_TOKEN=${bridgeToken}`);
  });

  it("is refused, its bridge stopped and its network removed, when its network reaches the browser's DevTools", () => {
    const { status, stderr, calls } = gate(ROUND, { STUB_DEVTOOLS_OPEN: "1" });
    expect(status).toBe(5);
    expect(stderr).toContain("refused");
    expect(calls.some((call) => call.startsWith("docker stop -t 5 la-round-bridge-round-0123456789ab"))).toBe(true);
    expect(calls.some((call) => call.startsWith("docker network rm la-round-net-round-0123456789ab"))).toBe(true);
    expect(calls.some((call) => call.includes("--name la-round-round-0123456789ab"))).toBe(false);
  });

  it("refuses an id that is not a round's", () => {
    const { status, calls } = gate("round start ../etc made-up-model");
    expect(status).toBe(2);
    expect(calls).toEqual([]);
  });
});

describe("the signed-in gate's status", () => {
  it("says the browser, the image and whether the view is on, as the browser's container says", () => {
    const off = gate("status");
    expect(off.status).toBe(0);
    expect(off.stdout).toBe("browser running since 2026-11-26T00:00:00Z\nimage sha256:made-up 2026-11-26\nview off\n");
    expect(gate("status", { STUB_VIEW_ON: "1" }).stdout).toMatch(/view on\n$/);
  });
});

describe("the signed-in gate's view", () => {
  it("hands the browser's container a new password of eight characters before switching it on, and prints it after the link's #", () => {
    const passwords = [1, 2].map(() => {
      const { status, stdout, calls } = gate("view on");
      expect(status).toBe(0);
      const handed = at(calls, (call) => call.startsWith("handed "));
      const on = at(calls, (call) => call === "docker kill -s USR1 life-archive-signed-in-browser");
      expect(handed).toBeGreaterThanOrEqual(0);
      expect(handed).toBeLessThan(on);
      const password = calls[handed]!.slice("handed ".length);
      expect(password).toMatch(/^[A-Za-z0-9_-]{8}$/);
      expect(stdout).toMatch(new RegExp(`^view on: https://made-up-host\\.example\\.ts\\.net/signed-in/vnc\\.html\\?autoconnect=1&resize=scale&path=signed-in/websockify#password=${password}\n$`));
      return password;
    });
    expect(passwords[0]).not.toBe(passwords[1]);
  });

  it("refuses a request it does not know", () => {
    expect(gate("rm -rf /").status).toBe(2);
  });
});
