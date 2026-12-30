// The notifier's Infinitary adapter on a made-up `infinitary-axi`: it takes each note with its id where INFINITARY_AXI
// names it, is never given an id it refuses, and is stopped where it does not answer. The desktop adapter is not run
// here: on a Mac it would put a notification on the screen.

import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunFailed } from "../childProcess.ts";
import { inboxId, infinitaryNotes, NOTE_ANSWER_MS } from "./infinitary.ts";
import { Notifier, notifierLayer, phoneNotes } from "./notifier.ts";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "notifier-"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

describe("Infinitary's inbox", () => {
  // The captain's ask: job notes go by `infinitary-axi note`.
  it("gets the note where INFINITARY_AXI names its command, and a refusal fails it", async () => {
    const command = join(home, "infinitary-axi");
    await writeFile(command, `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(home, "noted")}"\necho '{"listening": 1}'\n`);
    await chmod(command, 0o755);
    vi.stubEnv("INFINITARY_AXI", command);
    const send = () =>
      Effect.runPromise(
        Effect.flatMap(Notifier, (notifier) => notifier.note("job-halt-2026-12-07T14:39:00+11:00", "--the job stopped")).pipe(Effect.provide(notifierLayer(() => {}, "Job"))),
      );
    await send();
    expect((await readFile(join(home, "noted"), "utf8")).split("\n")).toEqual(["note", "--json", "--source", "life-archive", "--request-id", "job-halt-2026-12-07T14:39:00_11:00", "--", "--the job stopped", ""]);
    // As the command answers with the app closed or its command off: the sender hears, to send it again.
    await writeFile(command, "#!/bin/sh\nexit 1\n");
    await expect(send()).rejects.toThrow("is Infinitary open");
  });

  // The owner's ask: one notification on their phone after a restart, quiet at night. The inbox tells a rule from the
  // source alone, and answers how many took the note (its docs/axi-commands.md).
  it("gets a note for the owner's phone from a source of its own, quiet or not, and one no rule takes has gone nowhere", async () => {
    const command = join(home, "infinitary-axi");
    const send = (quiet: boolean) => Effect.runPromise(phoneNotes(() => {})("archive-locked:1", { text: "The archive is locked.", link: "https://your-mac.tail1234.ts.net/life-archive/", quiet }));
    vi.stubEnv("INFINITARY_AXI", "off");
    expect(await send(false)).toBe("no route");
    // A rule for the first source alone, as its owner may have made only one.
    await writeFile(command, `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(home, "noted")}"\n[ "$4" = life-archive-phone ] && echo '{"listening": 1}' || echo '{"listening": 0}'\n`);
    await chmod(command, 0o755);
    vi.stubEnv("INFINITARY_AXI", command);
    expect(await send(false)).toBe("taken");
    expect((await readFile(join(home, "noted"), "utf8")).split("\n").slice(6)).toEqual(["--", "The archive is locked.", "https://your-mac.tail1234.ts.net/life-archive/", ""]);
    expect(await send(true)).toBe("no route");
    expect((await readFile(join(home, "noted"), "utf8")).split("\n")[3]).toBe("life-archive-phone-quiet");
    // An answer that does not say whether a rule took it is sent again, under the id the inbox keeps one note for.
    for (const answer of ["", "noted", "{}", '{"listening": null}', '{"listening": "1"}', '{"listening": true}', '{"listening": -1}', '{"listening": 0.5}']) {
      await writeFile(command, `#!/bin/sh\necho '${answer}'\n`);
      await expect(send(false), answer).rejects.toThrow("did not say whether a rule took the note");
    }
  });

  it("is never given an id it refuses: a space, a line break, an accent and a length past 128 go", () => {
    // Infinitary's rule for a request id (its docs/axi-commands.md, the inbox's verbs).
    const taken = /^[A-Za-z0-9._:@/+-]{1,128}$/;
    for (const id of ["a b/c\né", `${"x".repeat(200)}+1`]) expect(inboxId(id), id).toMatch(taken);
    expect(inboxId(`${"x".repeat(200)}1`)).not.toBe(inboxId(`${"x".repeat(200)}2`));
  });

  it("fails a note the command has not answered in time, as a refusal, once the command is stopped", async () => {
    const command = join(home, "infinitary-axi");
    await writeFile(command, `#!/bin/sh\necho $$ > "${join(home, "pid")}"\nexec sleep 60\n`);
    await chmod(command, 0o755);
    const ran = () => readFile(join(home, "pid"), "utf8").then((pid) => Number(pid) || Promise.reject(new Error("not yet")));
    const [failed, pid] = await Effect.runPromise(
      Effect.gen(function* () {
        const noting = yield* Effect.forkChild(Effect.flip(infinitaryNotes(command, () => {}).note("recorder-check-failed-2026-12-16", "not checked")), { startImmediately: true });
        const pid = yield* Effect.promise(() => vi.waitFor(ran, { timeout: 10_000, interval: 5 }));
        yield* TestClock.adjust(NOTE_ANSWER_MS);
        return [yield* Fiber.join(noting), pid] as const;
      }).pipe(Effect.provide(TestClock.layer())),
    );
    expect(failed).toBeInstanceOf(RunFailed);
    expect(failed.message).toMatch(/^infinitary-axi did not answer within 30 s/);
    expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
  }, 15_000);
});
