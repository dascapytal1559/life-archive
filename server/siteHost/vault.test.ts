// The vault's half on this machine (vault.ts): made-up logins, a made-up bridge key and a temporary folder, never the
// archive's. A login is handed over sealed only to a job its rule names, within its daily limit; every hand-over,
// answer and refusal is in a hash-chained trail that holds no secret, no username and no length; a refusal, and a
// sign-in that stopped after its login was handed over, alert.
// Writers at once, in one process or two, take turns: the chain holds and the daily limit is never passed.

import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Effect, Layer } from "effect";
import { afterAll, describe, expect, it } from "vitest";
import { Notifier } from "../notifier/notifier.ts";
import { newLockKeys } from "./remote/lock.ts";
import { openLogin } from "./remote/seal.ts";
import { fillAnswer, handOver, listLogins, localBridgeKey, localBridgeKeyFile, type LoginRule, readTrail, recordAnswer, removeLogin, saveLogin, sealedFile, type TrailEvent, writeTrail } from "./vault.ts";

const bridge = newLockKeys();
const scratch = mkdtempSync(join(tmpdir(), "vault-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const NOW = Date.parse("2026-11-26T10:00:00+11:00");
const RULES: Record<string, LoginRule> = {
  "class-site": { kind: "password", origins: ["https://classes.example.org"], pages: ["^/login"], signIn: "https://classes.example.org/login", jobs: ["made-up-class-check"], dailyLimit: 2, bridge: "site-host" },
};

const alerts: string[] = [];
const notes = Layer.succeed(Notifier, { note: (_id: string, text: string) => Effect.sync(() => void alerts.push(text)) });
const run = <A, E>(effect: Effect.Effect<A, E, Notifier>) => Effect.runPromise(Effect.result(effect.pipe(Effect.provide(notes))));

describe("the vault", () => {
  it("seals a login that this machine cannot read and the bridge opens as its site's, with its rule's pages sealed in", async () => {
    await run(saveLogin(scratch, "class-site", { username: "quinn@example.org", secret: "made-up-password" }, bridge.publicKey, NOW, RULES));
    const sealed = readFileSync(sealedFile(scratch, "class-site"));
    expect(sealed.includes(Buffer.from("made-up-password"))).toBe(false);
    expect(sealed.includes(Buffer.from("quinn@example.org"))).toBe(false);
    expect(openLogin("class-site", sealed, bridge.privateKey)).toMatchObject({ origins: ["https://classes.example.org"], secret: "made-up-password" });
  });

  it("hands it over sealed to a job its rule names, within the daily limit, and refuses another job and the limit, alerting", async () => {
    expect(await run(handOver(scratch, "class-site", "someone-else", "session", NOW, RULES))).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/does not name the job someone-else/) } });
    for (let i = 0; i < 2; i++) expect(await run(handOver(scratch, "class-site", "made-up-class-check", "session", NOW + i, RULES))).toMatchObject({ _tag: "Success", success: expect.any(String) });
    expect(await run(handOver(scratch, "class-site", "made-up-class-check", "session", NOW + 5, RULES))).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/2 times today, its daily limit/) } });
    // A new day starts the count again; the owner's sign-in is open to every login.
    expect(await run(handOver(scratch, "class-site", "made-up-class-check", "session", NOW + 86_400_000, RULES))).toMatchObject({ _tag: "Success" });
    expect(await run(handOver(scratch, "class-site", "sign-in", "sign-in", NOW + 86_400_001, RULES))).toMatchObject({ _tag: "Success" });
    expect(await run(handOver(scratch, "nowhere", "made-up-class-check", "session", NOW, RULES))).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/name no login nowhere/) } });
    expect(alerts.filter((text) => text.includes("was not handed over"))).toHaveLength(3);
  });

  it("keeps every answer with what was typed, and alerts on a refusal and on a stop after the login was handed over", async () => {
    await run(recordAnswer(scratch, { site: "class-site", job: "made-up-class-check", via: "session", page: "https://classes.example.org/login", after: "https://classes.example.org/home", outcome: "accepted", typed: ["username", "password"] }, NOW + 10));
    await run(recordAnswer(scratch, { site: "class-site", job: "made-up-class-check", via: "session", page: "https://evil.example/login", outcome: "refused", why: "the tab is at https://evil.example" }, NOW + 11));
    const before = alerts.length;
    await run(recordAnswer(scratch, { site: "class-site", via: "round", page: "https://classes.example.org/login", outcome: "stopped", typed: ["username"], why: "the page asks for a code, which this login does not hold", shows: `usable code box "Verification code"${"; and more".repeat(100)}` }, NOW + 12));
    expect(alerts.some((text) => /refused to type class-site's login on https:\/\/evil\.example\/login/.test(text))).toBe(true);
    // A stop says what was typed before it, so a username already sent never reads as nothing.
    expect(alerts.slice(before)).toEqual([expect.stringMatching(/class-site's sign-in stopped on https:\/\/classes\.example\.org\/login, having typed username: the page asks for a code/)]);
    const { lines } = await readTrail(scratch);
    expect(lines.at(-3)).toMatchObject({ event: "accepted", typed: ["username", "password"], after: "https://classes.example.org/home" });
    expect(lines.at(-1)).toMatchObject({ event: "stopped", typed: ["username"], why: "the page asks for a code, which this login does not hold" });
    expect(lines.at(-1)!.shows).toHaveLength(600);
  });

  it("a page that asked for nothing a login answers is kept in the trail with no alert: no login was handed over for it", async () => {
    const before = alerts.length;
    await run(recordAnswer(scratch, { site: "class-site", job: "made-up-class-check", via: "session", page: "https://classes.example.org/home", outcome: "stopped", typed: [], why: "the page shows no sign-in box" }, NOW + 13, false));
    expect(alerts).toHaveLength(before);
    expect((await readTrail(scratch)).lines.at(-1)).toMatchObject({ event: "stopped", typed: [], why: "the page shows no sign-in box" });
  });

  it("reads a round's fill as an answer for the trail, and passes over a line that is none", () => {
    expect(fillAnswer({ id: "made-up", at: "2026-12-06T10:00:00.000Z", site: "class-site", page: "https://classes.example.org/login", outcome: "stopped", why: "made-up why", typed: ["password", "made-up"], shows: "made-up shows" }, "made-up-round", "round")).toEqual({
      site: "class-site", job: "made-up-round", via: "round", page: "https://classes.example.org/login", outcome: "stopped", why: "made-up why", typed: ["password"], shows: "made-up shows",
    });
    expect(fillAnswer({ site: "class-site", page: null, outcome: "accepted", typed: ["pin"] }, "made-up-round", "round")).toMatchObject({ outcome: "accepted", typed: ["pin"] });
    for (const none of [null, "made-up", { site: "class-site", outcome: "filled" }, { outcome: "accepted" }]) expect(fillAnswer(none, "made-up-round", "round")).toBeNull();
  });

  it("keeps a trail whose chain holds, that holds no secret, username or length, and that shows an edit", async () => {
    expect(await run(removeLogin(scratch, "class-site", NOW + 20))).toMatchObject({ _tag: "Success", success: true });
    const { lines, broken } = await readTrail(scratch);
    expect(broken).toBeNull();
    expect(lines.map((line) => line.event)).toEqual(["saved", "refused", "handed", "handed", "refused", "handed", "handed", "refused", "accepted", "refused", "stopped", "stopped", "removed"]);
    const text = readFileSync(join(scratch, "site-host", "logins.log"), "utf8");
    for (const secret of ["made-up-password", "quinn@example.org", "16"]) expect(text.includes(`"${secret}"`)).toBe(false);
    const edited = text.split("\n");
    edited[3] = edited[3]!.replace("session", "round");
    writeFileSync(join(scratch, "site-host", "logins.log"), edited.join("\n"));
    expect((await readTrail(scratch)).broken).toBe(5);
  });
});

describe("writers at once", () => {
  const made: string[] = [];
  afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const folder = () => made[made.push(mkdtempSync(join(tmpdir(), "vault-at-once-"))) - 1]!;

  it("chain each line to the one before, in one process", async () => {
    const dir = folder();
    await run(Effect.forEach(Array.from({ length: 40 }, (_, i) => i), (i) => writeTrail(dir, { event: "accepted", site: "class-site", via: `round-${i}` }, NOW + i), { concurrency: "unbounded" }));
    const { lines, broken } = await readTrail(dir);
    expect(broken).toBeNull();
    expect(lines).toHaveLength(40);
    expect(existsSync(join(dir, "site-host", "logins.lock"))).toBe(false);
  });

  it("chain each line to the one before, in two processes", async () => {
    const dir = folder();
    const repo = join(import.meta.dirname, "..", "..");
    const writer = (name: string) =>
      promisify(execFile)(
        process.execPath,
        ["--input-type=module", "-e", `import { Effect } from "effect"; import { writeTrail } from ${JSON.stringify(join(import.meta.dirname, "vault.ts"))};
for (let i = 0; i < 25; i++) await Effect.runPromise(writeTrail(${JSON.stringify(dir)}, { event: "accepted", site: "class-site", via: "${name}-" + i }));`],
        { cwd: repo },
      );
    await Promise.all([writer("first"), writer("second")]);
    const { lines, broken } = await readTrail(dir);
    expect(broken).toBeNull();
    expect(lines).toHaveLength(50);
  }, 30_000);

  it("count hand-overs one at a time, so the daily limit is never passed", async () => {
    const dir = folder();
    await run(saveLogin(dir, "class-site", { username: null, secret: "made-up-password" }, bridge.publicKey, NOW, RULES));
    const tries = await Promise.all(Array.from({ length: 6 }, (_, i) => run(handOver(dir, "class-site", "made-up-class-check", "session", NOW + i, RULES))));
    expect(tries.filter((one) => one._tag === "Success")).toHaveLength(2);
    const { lines, broken } = await readTrail(dir);
    expect(broken).toBeNull();
    expect(lines.filter((line) => line.event === "handed")).toHaveLength(2);
    expect(lines.filter((line) => line.event === "refused")).toHaveLength(4);
  });

  it("take over a lock its process left behind", async () => {
    const dir = folder();
    await run(writeTrail(dir, { event: "accepted", site: "class-site" }, NOW));
    // A process id no process has: the highest macOS and Linux give out is well below it.
    writeFileSync(join(dir, "site-host", "logins.lock"), "99999999 left-behind");
    await run(writeTrail(dir, { event: "accepted", site: "class-site" }, NOW + 1));
    expect((await readTrail(dir)).lines).toHaveLength(2);
    expect(existsSync(join(dir, "site-host", "logins.lock"))).toBe(false);
  });

  it("says when a login was last typed: by a line that typed something, or one written before answers said what was typed", async () => {
    const dir = folder();
    await run(saveLogin(dir, "class-site", { username: null, secret: "made-up-password" }, bridge.publicKey, NOW - 1, RULES));
    const last = async () => (await listLogins(dir, NOW + 100)).find((one) => one.site === "class-site")?.lastUsed ?? null;
    expect(await last()).toBeNull();
    // A line of before December 2026, when the bridge's answer was "filled": the chain keeps it as it was written.
    await run(writeTrail(dir, { event: "filled", site: "class-site", via: "round" } as unknown as TrailEvent, NOW));
    expect(await last()).toBe(new Date(NOW).toISOString());
    await run(recordAnswer(dir, { site: "class-site", via: "round", page: null, outcome: "stopped", typed: [], why: "made-up" }, NOW + 1, false));
    expect(await last()).toBe(new Date(NOW).toISOString());
    await run(recordAnswer(dir, { site: "class-site", via: "round", page: null, outcome: "stopped", typed: ["username"], why: "made-up" }, NOW + 2));
    expect(await last()).toBe(new Date(NOW + 2).toISOString());
    expect((await readTrail(dir)).broken).toBeNull();
  });

  it("makes this machine's own bridge key once, its owner's alone, outside the archive's folder, and opens a login sealed to it", async () => {
    const file = join(scratch, "made-up-home", "vault", "bridge.key");
    const made = localBridgeKey(file);
    expect(made.made).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(scratch, "made-up-home", "vault")).mode & 0o777).toBe(0o700);
    expect(localBridgeKey(file)).toEqual({ publicKey: made.publicKey, made: false });
    await run(saveLogin(scratch, "class-site", { username: null, secret: "made-up-local-password" }, made.publicKey, NOW, RULES));
    expect(openLogin("class-site", readFileSync(sealedFile(scratch, "class-site")), readFileSync(file, "utf8")).secret).toBe("made-up-local-password");
    const env = { LIFE_ARCHIVE_VOLUME: "" };
    expect(localBridgeKeyFile({ ...env, LIFE_ARCHIVE_BRIDGE_KEY: "/made-up/key" })).toBe("/made-up/key");
    expect(localBridgeKeyFile(env, "/Users/made-up", "darwin")).toBe("/Users/made-up/Library/Application Support/LifeArchive/vault/bridge.key");
    expect(localBridgeKeyFile(env, "/home/made-up", "linux")).toBe("/home/made-up/.local/share/life-archive/vault/bridge.key");
  });
});
