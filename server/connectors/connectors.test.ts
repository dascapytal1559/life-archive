// The connectors' own pieces of the core: the zip reader an import reads exports with (zip.ts), and the contract's
// envelope (contract.ts): its events checked, a kind of a module's checked by that module's check alone, and a command
// checked by the checks its connector carries, each refusal naming the field and never quoting a value. Made up: the
// made-up garden's readings and a made-up command.

import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RAIN_READING } from "../fixtures/garden.ts";
import { checkReading } from "../fixtures/garden/readings.ts";
import { count, text, validateCommand, validateEvent, type EnvelopeEvent } from "./contract.ts";
import { writeZip, ZipFile } from "./zip.ts";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "life-archive-connectors-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("zip", () => {
  it("reads back what it writes, including empty files and non-ASCII names", async () => {
    const path = join(dir, "test.zip");
    const big = "x".repeat(100_000);
    await writeZip(path, [
      { name: "Cléo_1.json", data: "{}" },
      { name: "media/a/empty.bin", data: "" },
      { name: "media/b/big.txt", data: big, modified: "2026-12-04T23:10:55" },
    ]);
    const zip = await ZipFile.open(path);
    try {
      expect(zip.entries.map((e) => e.name)).toEqual(["Cléo_1.json", "media/a/empty.bin", "media/b/big.txt"]);
      // Each entry's time as the zip keeps it, to two seconds and with no zone; 2026-01-01 when none is given.
      expect(zip.entries.map((e) => e.modified)).toEqual(["2026-01-01T00:00:00", "2026-01-01T00:00:00", "2026-12-04T23:10:54"]);
      expect((await zip.read(zip.entries[0])).toString()).toBe("{}");
      expect((await zip.read(zip.entries[1])).length).toBe(0);
      expect((await zip.read(zip.entries[2])).toString()).toBe(big);
    } finally {
      await zip.close();
    }
  });

  it("rejects a file that is not a zip", async () => {
    const path = join(dir, "not.zip");
    await writeFile(path, "hello");
    await expect(ZipFile.open(path)).rejects.toThrow(/not a zip file/);
  });
});

describe("validateEvent", () => {
  it("accepts the envelope's well-formed events", () => {
    const ok: EnvelopeEvent[] = [
      { kind: "tally", name: "skipped", count: 2 },
      { kind: "progress", done: 1 },
      { kind: "progress", done: 1, total: 3, note: "files read" },
      { kind: "checkpoint", cursor: null },
      { kind: "checkpoint", cursor: { since: "s1" } },
      { kind: "state", state: "connected" },
      { kind: "state", state: "logged-out", detail: "the bridge has no login" },
      { kind: "send-result", request: "r1", status: "sent", messageId: "user:1/2" },
      { kind: "send-result", request: "r1", status: "failed", error: "no" },
    ];
    for (const event of ok) expect(validateEvent(event)).toEqual({ event });
  });

  it("checks sync events", () => {
    expect(validateEvent({ kind: "checkpoint" })).toEqual({ error: "(checkpoint) cursor is missing" });
    expect(validateEvent({ kind: "state", state: "happy" })).toEqual({ error: expect.stringMatching(/state must be one of/) });
    expect(validateEvent({ kind: "send-result", request: "r", status: "maybe" })).toEqual({ error: expect.stringMatching(/status must be one of/) });
  });

  it("names the field that is wrong without quoting any value", () => {
    const secret = "a very private message";
    const cases: Array<[unknown, RegExp]> = [
      [{ kind: "tally", name: "skipped", count: secret }, /count must be a whole number/],
      [{ kind: "progress", done: 1, note: 5 }, /note must be a non-empty string/],
      [{ kind: "state", state: secret }, /state must be one of/],
      [{ kind: "send-result", request: "r", status: "failed", error: "" }, /error must be a non-empty string/],
      // A module's kind, when the connector's own module declares none: no kind at all.
      [{ kind: "message", id: "m", text: secret }, /unknown kind/],
      [{ kind: secret }, /unknown kind/],
      [[secret], /not a JSON object/],
    ];
    for (const [event, reason] of cases) {
      const result = validateEvent(event);
      expect(result).toEqual({ error: expect.stringMatching(reason) });
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("checks a kind the connector's own module declares by the module's check, and refuses any other kind no one lists", () => {
    // The made-up garden's (server/fixtures/garden/readings.ts), as its connectors' host is given it.
    const own = { [RAIN_READING]: checkReading };
    const reading = { kind: RAIN_READING, at: 1, mm: 2.5, bed: "herb bed" };
    expect(validateEvent(reading, own)).toEqual({ event: reading });
    expect(validateEvent({ ...reading, mm: -1 }, own)).toEqual({ error: `(${RAIN_READING}) mm must be millimetres of rain, 0 or more` });
    expect(validateEvent({ ...reading, at: "2026-11-11" }, own)).toEqual({ error: `(${RAIN_READING}) at must be milliseconds since the epoch` });
    // Not this connector's module's kind (another's, say), nor the envelope's: unknown, as ever.
    expect(validateEvent(reading)).toEqual({ error: "has an unknown kind" });
    expect(validateEvent({ kind: "frost-reading", at: 1 }, own)).toEqual({ error: "has an unknown kind" });
    // A kind of the envelope's is the core's to check, whatever a module declares of it.
    expect(validateEvent({ kind: "tally", name: "skipped", count: -1 }, { tally: () => null })).toEqual({ error: "(tally) count must be a whole number" });
    // A name that is no kind of anyone's, though a table has it, names no check.
    expect(validateEvent({ kind: "constructor" }, own)).toEqual({ error: "has an unknown kind" });
    expect(validateEvent({ kind: "toString" }, own)).toEqual({ error: "has an unknown kind" });
  });

  it("says a module's check that throws failed, without its message, which could quote a value", () => {
    const secret = "a very private reading";
    const own = { [RAIN_READING]: (e: Record<string, unknown>) => { throw new Error(`cannot read ${String(e.note)}`); } };
    const result = validateEvent({ kind: RAIN_READING, note: secret }, own);
    expect(result).toEqual({ error: `(${RAIN_READING}) could not be checked: its module's check failed` });
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});

describe("validateCommand", () => {
  // A made-up command a connector answers, with its check: water a bed with so many litres.
  const commands = { water: (c: Record<string, unknown>) => text(c, "bed") ?? count(c, "litres") };
  const water = { command: "water", request: "r1", bed: "a very private bed", litres: 2 };

  it("passes a command the connector answers, its request and its own fields as its check holds them", () => {
    expect(validateCommand(water, commands)).toEqual({ command: water });
  });

  it("refuses what is no command, one the connector does not answer, and one its check refuses, naming the field and never quoting a value", () => {
    const cases: Array<[unknown, string]> = [
      [[water], "is not a JSON object"],
      [{ ...water, command: "prune" }, "has an unknown command"],
      [{ ...water, command: 5 }, "has an unknown command"],
      // A name that is no command, though a table has it.
      [{ ...water, command: "constructor" }, "has an unknown command"],
      // The envelope's own field first, then the command's.
      [{ ...water, request: undefined, litres: -1 }, "(water) request must be a non-empty string"],
      [{ ...water, bed: 5 }, "(water) bed must be a non-empty string"],
      [{ ...water, litres: "a very private bed" }, "(water) litres must be a whole number"],
    ];
    for (const [command, error] of cases) {
      const result = validateCommand(command, commands);
      expect(result).toEqual({ error });
      expect(JSON.stringify(result)).not.toContain("a very private bed");
    }
    // A connector that answers none refuses every command.
    expect(validateCommand(water, {})).toEqual({ error: "has an unknown command" });
  });

  it("says a connector's check that throws failed, without its message", () => {
    const result = validateCommand(water, { water: (c) => { throw new Error(`no bed ${String(c.bed)}`); } });
    expect(result).toEqual({ error: "(water) could not be checked: its connector's check failed" });
    expect(JSON.stringify(result)).not.toContain("a very private bed");
  });
});
