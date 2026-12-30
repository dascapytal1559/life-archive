// The Eight Sleep routine over made-up state, mail and archive commands: which email is a new export, what each run
// does with it, that a failed filing stops it once telling firstmate the step while a failed search, or a mail service
// that does not answer, is tried again, and that a connector gone quiet is said.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { ArchiveCommands, type Mail, MailFailed, type MailFound, moduleDatabaseFile, Notifier, openModuleDatabase, RunFailed, wallClock } from "life-archive/sdk/server.ts";
import { SLEEP_DATABASE } from "../../server/db.ts";
import { SLEEP } from "../../wire.ts";
import { CONNECTOR, EXPORT_FILE, EXPORT_SENDER, exportIn, PLATFORM_FOLDER } from "./mail.ts";
import { type RoundOptions, watchRound } from "./round.ts";
import { EMPTY_STATE, readState, type RoutineState, stateFile, writeState } from "./state.ts";

// Times in the archive's zone, as the routine reckons its days, whatever the machine's is.
const at = (wall: string) => wallClock(wall.slice(0, 10), wall.slice(11, 16));
const iso = (wall: string) => new Date(at(wall)).toISOString();
const NOW = at("2026-12-08T09:00:00");
/** Eight Sleep's sender, as a search says it. */
const EIGHT_SLEEP = `Privacy <privacy${EXPORT_SENDER}>`;
const exportMail = (id: number, wall: string) => ({ id, from: EIGHT_SLEEP, at: iso(wall), attachments: [EXPORT_FILE] });

describe("the export's email", () => {
  it("is the newest message since the last with the export attached", () => {
    const messages = [exportMail(1, "2026-11-27T16:00:00"), exportMail(2, "2026-12-02T03:00:00"), { ...exportMail(3, "2026-12-02T04:00:00"), attachments: ["notes.pdf"] }];
    expect(exportIn(messages, at("2026-12-01T10:00:00"))?.id).toBe(2);
    expect(exportIn(messages, at("2026-12-02T03:00:00"))).toBeNull();
  });

  it("is from an address of Eight Sleep's domain, whatever a sender's name says", () => {
    const from = (sender: string) => exportIn([{ ...exportMail(1, "2026-12-02T03:00:00"), from: sender }], 0)?.id ?? null;
    expect([from(EIGHT_SLEEP), from(`privacy${EXPORT_SENDER}`), from(`Help <Help${EXPORT_SENDER.toUpperCase()}>`)]).toEqual([1, 1, 1]);
    for (const other of [`privacy${EXPORT_SENDER} <ada@example.com>`, `"<privacy${EXPORT_SENDER}>" <ada@example.com>`, `x${EXPORT_SENDER}.other.example`, `Help <x${EXPORT_SENDER}.other.example>`, `x@not${EXPORT_SENDER.slice(1)}`, `privacy${EXPORT_SENDER} <>`]) expect(from(other), other).toBeNull();
  });
});

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "eight-sleep-routine-"));
});
afterEach(async () => rm(dataDir, { recursive: true, force: true }));

/** What a made-up import says, as `npm run archive -- import` says it. */
const IMPORTED = [
  "Imported /made-up/platform-exports/eight-sleep/2026-12-08 with eight-sleep-export.",
  "Events, sleep_night: 6 new, 0 changed, 300 already had.",
  "Nights held back, still being recorded when the export was built: 1; the next export brings them whole.",
  "  eight-sleep-nights-without-score: 7",
].join("\n");

/** What the made-up mail hands over as Eight Sleep's export. */
const EXPORT = "made-up export";

/** Made-up mail and archive commands: a search answers `found`; each thing asked of either is recorded, in order; `failing` names one that fails (the import's rehearsal is "rehearse"), the mail's as `unanswered` says. */
function fakeArchive(found: Array<Omit<MailFound, "subject">>, failing?: string, unanswered = false) {
  const ran: string[][] = [];
  const asked = <A>(args: string[], answer: A): Effect.Effect<A, MailFailed> =>
    Effect.suspend(() => {
      ran.push(args);
      return args[0] === failing ? Effect.fail(new MailFailed({ message: `the mail's ${args[0]} failed`, unanswered })) : Effect.succeed(answer);
    });
  const mail: Mail = {
    search: (query) => asked(["search", query], found.map((one) => ({ ...one, subject: "Your data" }))),
    words: () => Effect.die("the routine reads no message"),
    image: () => Effect.die("the routine asks for no image"),
    attachment: (id, name) => asked(["attachment", String(id), name], { name, content: Buffer.from(EXPORT) }),
  };
  const layer = Layer.succeed(ArchiveCommands, {
    coversTo: Effect.succeed({}),
    archive: (args: string[]) =>
      Effect.suspend(() => {
        ran.push(args);
        const name = args[0] === "import" && !args.includes("--dry-run") ? "import" : args.includes("--dry-run") ? "rehearse" : args[0];
        if (name === failing) return Effect.fail(new RunFailed({ message: `${args[0]} failed`, code: 1 }));
        return Effect.succeed(args[0] === "import" ? IMPORTED : "");
      }),
    checkData: Effect.succeed({ ok: true, problems: 0 }),
  });
  return { layer, mail, ran };
}

function fakeNotes() {
  const notes = new Map<string, string>();
  return { notes, layer: Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void (notes.has(id) || notes.set(id, text))) }) };
}

const unsent = { notes: new Map<string, string>(), layer: Layer.succeed(Notifier, { note: () => Effect.fail(new RunFailed({ message: "no inbox" })) }) };

const run = (extra: Partial<RoundOptions> = {}, archive = fakeArchive([]), notes = fakeNotes()) =>
  watchRound({ dataDir, now: NOW, dryRun: false, log: () => {}, mail: archive.mail, ...extra }).pipe(Effect.provide(Layer.mergeAll(archive.layer, notes.layer)));

/** The module's own record of its imports and its connector, changed by `sql`. */
const record = (sql: string, ...values: Array<string | number>) =>
  Effect.promise(async () => {
    const file = moduleDatabaseFile(dataDir, SLEEP, SLEEP_DATABASE);
    await mkdir(dirname(file), { recursive: true });
    const { db } = openModuleDatabase(file, SLEEP_DATABASE);
    db.prepare(sql).run(...values);
    db.close();
  });

const stateWith = (state: Partial<RoutineState>) => Effect.promise(() => writeState(dataDir, { ...EMPTY_STATE, ...state }));
const state = () => Effect.promise(() => readState(dataDir));
const filedOn = (mail: number, wall: string) => ({ mail, arrivedAt: iso(wall), folder: join(dataDir, PLATFORM_FOLDER, wall.slice(0, 10)), importedAt: iso(wall) });

describe("a run", () => {
  it.live("files, imports and checks an export nobody told it of, tells firstmate, and asks to archive an email still in the inbox", () =>
    Effect.gen(function* () {
      const archive = fakeArchive([exportMail(9, "2026-12-08T03:43:00")]);
      const notes = fakeNotes();
      expect((yield* run({}, archive, notes)).did).toMatch(/^filed and imported the export of /);
      expect(archive.ran.map((args) => args[0])).toEqual(["search", "attachment", "backup", "import", "import"]);
      const folder = join(dataDir, PLATFORM_FOLDER, "2026-12-08");
      expect(archive.ran[0]).toEqual(["search", "from:@eightsleep.com after:2026-11-08 has:attachment"]);
      expect(archive.ran[1]).toEqual(["attachment", "9", EXPORT_FILE]);
      expect(yield* Effect.promise(() => readFile(join(folder, EXPORT_FILE), "utf8"))).toBe(EXPORT);
      expect(archive.ran[3]).toEqual(["import", "eight-sleep-export", folder, "--dry-run"]);
      expect(yield* state()).toMatchObject({ filing: null, filed: [{ mail: 9, folder }] });
      const [said] = [...notes.notes.values()];
      expect(said).toContain("(message #9) is to be archived if it is still in the inbox");
      // Every line of the import's counts, a night held back as still being recorded among them.
      expect(said).toContain(
        "imported (Events, sleep_night: 6 new, 0 changed, 300 already had. Nights held back, still being recorded when the export was built: 1; the next export brings them whole. eight-sleep-nights-without-score: 7)",
      );
    }));

  it.live("stops at a failed import, telling firstmate the step once, and once resumed goes on from the same email", () =>
    Effect.gen(function* () {
      const mail = [exportMail(9, "2026-12-08T03:43:00")];
      const failing = fakeArchive(mail, "import");
      const notes = fakeNotes();
      expect((yield* run({}, failing, notes)).did).toBe('stopped at "import"');
      expect((yield* run({}, failing, notes)).did).toContain('stopped at "import"');
      expect([...notes.notes.values()]).toEqual([expect.stringContaining('stopped at "import": import failed')]);
      expect(failing.ran.filter((args) => args[0] === "search")).toHaveLength(1);
      // The export it saved is there already: the filing goes on in its folder, with no search again.
      const { folder } = (yield* state()).filing!;
      yield* stateWith({ ...(yield* state()), halt: null });
      const archive = fakeArchive(mail);
      expect((yield* run({}, archive)).did).toMatch(/^filed and imported the export/);
      expect(archive.ran.map((args) => args[0])).toEqual(["attachment", "backup", "import", "import"]);
      expect(yield* state()).toMatchObject({ filing: null, filed: [{ mail: 9, folder }] });
    }));

  it.live("searches again after a search that failed, telling firstmate once when it has for hours, and again when a note did not go", () =>
    Effect.gen(function* () {
      const failing = fakeArchive([], "search");
      const notes = fakeNotes();
      yield* run({}, failing, notes);
      yield* run({ now: at("2026-12-08T14:45:00") }, failing, notes);
      expect(notes.notes.size).toBe(0);
      const logged: string[] = [];
      yield* run({ now: at("2026-12-08T15:00:00"), log: (line) => void logged.push(line) }, failing, unsent);
      expect(logged).toEqual([expect.stringMatching(/^ERROR could not tell firstmate \(eight-sleep-search-.*\): no inbox\. The note: .*the mail's search failed/)]);
      yield* run({ now: at("2026-12-08T15:15:00") }, failing, notes);
      yield* run({ now: at("2026-12-08T15:30:00") }, failing, notes);
      expect(notes.notes.size).toBe(1);
      expect((yield* run({ now: at("2026-12-08T15:45:00") }, fakeArchive([exportMail(9, "2026-12-08T03:43:00")]))).did).toMatch(/^filed/);
      expect((yield* state()).searchFailing).toBeNull();
    }));

  it.live("asks again for an export the mail service did not answer for, never stopping; one it refuses stops it", () =>
    Effect.gen(function* () {
      const mail = [exportMail(9, "2026-12-08T03:43:00")];
      const notes = fakeNotes();
      const silent = fakeArchive(mail, "attachment", true);
      expect((yield* run({}, silent, notes)).did).toBe("could not read the mail: the mail's attachment failed");
      expect(yield* state()).toMatchObject({ halt: null, filing: { mail: 9 } });
      yield* run({ now: at("2026-12-08T15:00:00") }, silent, notes);
      expect([...notes.notes.values()]).toEqual([expect.stringContaining("has not been able to read the mail for an export since")]);
      expect((yield* run({}, fakeArchive(mail, "attachment"), notes)).did).toBe('stopped at "save the export"');
      yield* stateWith({ ...(yield* state()), halt: null });
      expect((yield* run({}, fakeArchive(mail), notes)).did).toMatch(/^filed and imported the export/);
      expect((yield* state()).searchFailing).toBeNull();
    }));

  it.live("never files an export twice, nor one imported by hand, and files two of one day apart", () =>
    Effect.gen(function* () {
      const day = join(dataDir, PLATFORM_FOLDER, "2026-12-08");
      yield* Effect.promise(() => mkdir(day, { recursive: true }));
      yield* Effect.promise(() => writeFile(join(day, EXPORT_FILE), EXPORT));
      yield* stateWith({ filed: [filedOn(9, "2026-12-08T10:00:00")] });
      const later = { now: at("2026-12-08T15:10:00") };
      const first = exportMail(9, "2026-12-08T10:00:00");
      expect((yield* run(later, fakeArchive([first]))).did).toContain("no export has come");
      const archive = fakeArchive([first, exportMail(12, "2026-12-08T15:00:00")]);
      yield* run(later, archive);
      expect(archive.ran[1]).toEqual(["attachment", "12", EXPORT_FILE]);
      expect((yield* state()).filed.at(-1)).toMatchObject({ mail: 12, folder: join(day, "message-12") });

      const importedByHand = "INSERT INTO source (platform, connector, kind, label, started_at, finished_at, status) VALUES ('eight-sleep', ?, 'export', ?, 1, 1, 'ok')";
      yield* record(importedByHand, CONNECTOR, "platform-exports/eight-sleep/2026-12-10");
      const tenth = { now: at("2026-12-11T09:00:00") };
      expect((yield* run(tenth, fakeArchive([exportMail(15, "2026-12-10T08:00:00")]))).did).toContain("no export has come");
      expect((yield* run(tenth, fakeArchive([exportMail(16, "2026-12-11T08:00:00")]))).did).toMatch(/^filed/);
    }));

  it.live("reads a state kept when it also asked for exports, and files none of its own again", () =>
    Effect.gen(function* () {
      yield* stateWith({});
      const before = { outstanding: null, lastRequested: iso("2026-12-04T09:15:00"), lastAttempt: null, halt: null, filed: [{ requestedAt: null, ...filedOn(9, "2026-12-08T03:43:00") }] };
      yield* Effect.promise(() => writeFile(stateFile(dataDir), JSON.stringify(before)));
      expect((yield* run({}, fakeArchive([exportMail(9, "2026-12-08T03:43:00")]))).quiet).toBe(true);
      expect(Object.keys(yield* state()).toSorted()).toEqual(Object.keys(EMPTY_STATE).toSorted());
    }));

  it.live("tells firstmate once when the connector has read nothing for three days, stopped or not, and never of one that is off", () =>
    Effect.gen(function* () {
      const notes = fakeNotes();
      yield* run({}, fakeArchive([]), notes);
      expect(notes.notes.size).toBe(0);
      yield* record("INSERT INTO connector_state (connector, status, last_ok_at) VALUES ('eight-sleep', 'running', ?)", at("2026-12-05T10:00:00"));
      yield* stateWith({ halt: { at: iso("2026-12-07T10:00:00"), step: "import", why: "made up" } });
      yield* run({}, fakeArchive([]), notes);
      expect(notes.notes.size).toBe(0);
      for (const now of [at("2026-12-08T10:00:00"), at("2026-12-08T10:15:00")]) yield* run({ now }, fakeArchive([]), notes);
      expect([...notes.notes.values()]).toEqual([expect.stringContaining("has read no nights since")]);
    }));
});
