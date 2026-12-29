// Health's write at the agents' door (agents.ts's health_measurement_add), served by the door itself (server/mcp/) over a folder of the test's
// own and driven by the official MCP client: a facts key is not offered it; a key granted write:health logs a blood
// pressure as its two tests in their unit, kept in measured.json and judged on the Medical record page as results from
// "Self-measured", the answer and the call log holding no value; a vague test or a wrong unit logs nothing; the
// command's remove takes them out; and its time is by start_here's "Times on anything you log" (stated, else when he
// told it as time told, else none on its day).

import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dayKey, timeOfDay, wallClock } from "life-archive/sdk/server.ts";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpByHand } from "../fixtures/health.ts";
import health from "../module.ts";
import { healthAnswer } from "./judge.ts";
import { addMeasurements, readMeasured, removeMeasurements } from "./measured.ts";

const placing = vi.hoisted(() => ({ broken: false }));
vi.mock("life-archive/sdk/server.ts", async (actual) => {
  const sdk = await actual<typeof import("life-archive/sdk/server.ts")>();
  return {
    ...sdk,
    placeEntry: (...args: Parameters<typeof sdk.placeEntry>) => {
      if (placing.broken) throw new TypeError("made-up bug in placing");
      return sdk.placeEntry(...args);
    },
  };
});

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-health-agents-"));
  life = await testingLifeArchive(root, health);
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], Date.now());
  writerKey = keys.add("rituals-agent", ["write:health"], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
});

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

describe("health_measurement_add", () => {
  it("is not offered to a facts key", async () => {
    const client = await connect(factsKey);
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("health_measurement_add");
    expect((await call(client, "start_here", {})).text).toContain("`health_measurement_add` (a write, needs `write:health` (or `write`)");
    await client.close();
  });

  it("logs a blood pressure as its two tests, judged on the page from Self-measured, and the command's remove takes it out", async () => {
    const client = await connect(writerKey);
    const written = await call(client, "health_measurement_add", {
      measurements: [{ test: "Blood pressure, systolic", value: 131, unit: "mmHg" }, { test: "bp-diastolic", value: 79, unit: "mmHg" }], day: "2026-11-11", time: "07:30",
    });
    expect(written.isError).toBe(false);
    const answer = JSON.parse(written.text) as { logged: Array<{ measurement: number }>; undo: string };
    expect(answer.logged).toEqual([
      { measurement: 1, test: "bp-systolic", date: "2026-11-11", time: "07:30", time_basis: "user_stated" },
      { measurement: 2, test: "bp-diastolic", date: "2026-11-11", time: "07:30", time_basis: "user_stated" },
    ]);
    expect(answer.undo).toBe("npm run module -- health measured remove 1 2");
    expect(written.text).not.toMatch(/131|79/);
    expect(keys.calls({ agent: "rituals-agent", last: 1 })[0]).toMatchObject({ tool: "health_measurement_add", access: "write", ok: true, arguments: { op: "measurement_add", day: "2026-11-11", time: "07:30" } });
    // Nor does any call's log: what it was given and what went wrong, the parts a value could be in. Not the whole
    // record, whose time and duration are the clock's digits, and may hold these.
    for (const logged of keys.calls({ agent: "rituals-agent" })) expect(JSON.stringify([logged.arguments, logged.error])).not.toMatch(/\b(?:131|79)\b/);
    // A weight later that day, untimed, in its test's unit.
    await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72.4, unit: "kg" }], day: "2026-11-11" });
    const measured = await readMeasured(root);
    expect(measured?.measurements.map((m) => [m.test, m.value, m.by])).toEqual([["bp-systolic", 131, "rituals-agent"], ["bp-diastolic", 79, "rituals-agent"], ["weight", 72.4, "rituals-agent"]]);
    // Logged for a day that is not when he told it, with no time said: on its day with none.
    expect(measured?.measurements.at(-1)).toMatchObject({ date: "2026-11-11", time: null, time_basis: null });
    const page = healthAnswer({ byHand: madeUpByHand(), imported: null, measured, labs: [], today: "2026-11-12", peak: null, exercise: false });
    const systolic = page.tests.find((t) => t.key === "bp-systolic")!;
    expect(systolic.points.at(-1)).toMatchObject({ date: "2026-11-11", value: 131, lab: "Self-measured, 07:30" });
    expect(page.tests.find((t) => t.key === "weight")!.points.at(-1)).toMatchObject({ value: 72.4, lab: "Self-measured" });
    expect((await removeMeasurements(root, [1, 2])).map((m) => m.id)).toEqual([1, 2]);
    expect((await readMeasured(root))?.measurements.map((m) => m.id)).toEqual([3]);
    await client.close();
  });

  it("logs nothing for a test that names no one test, a unit not the test's, or a day to come", async () => {
    const client = await connect(writerKey);
    const before = (await readMeasured(root))?.measurements.length ?? 0;
    const vague = await call(client, "health_measurement_add", { measurements: [{ test: "glucose", value: 5.1, unit: "mmol/L" }, { test: "weight", value: 72, unit: "kg" }], day: "2026-11-11" });
    expect(vague).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing logged: "glucose" names several tests; it might be: glucose-fasting \(Glucose, fasting, mmol\/L\); glucose-random/) });
    const pounds = await call(client, "health_measurement_add", { measurements: [{ test: "Weight", value: 160, unit: "lb" }], day: "2026-11-11" });
    expect(pounds).toMatchObject({ isError: true, text: "nothing logged: weight is in kg, not lb: convert it, and give its unit." });
    const later = await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72, unit: "kg" }], day: "2999-01-01" });
    expect(later).toMatchObject({ isError: true, text: expect.stringMatching(/is after today/) });
    for (const day of ["2026-02-31", "2026-02-32", "2026-11-00", "2026-00-10"]) {
      expect(await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72, unit: "kg" }], day })).toEqual({ isError: true, text: `nothing logged: ${day} is no day of the calendar` });
    }
    expect((await readMeasured(root))?.measurements.length ?? 0).toBe(before);
    // Nor is a file the page could not read written by any other way in.
    await expect(addMeasurements(root, [{ test: "weight", date: "2026-02-32", time: null, value: 72, unit: "kg", by: "hand", at: "2026-11-12T00:00:00.000Z" }])).rejects.toThrow(/a date/);
    expect((await readMeasured(root))?.measurements.length ?? 0).toBe(before);
    await client.close();
  });

  it("takes its time by the one rule: when he told it, marked as time told, when he says none; his own time; none when his words put it earlier", async () => {
    const client = await connect(writerKey);
    // His message arrived on a made-up morning; its day as the archive's clock reads it.
    const told = "2026-11-11T21:45:00Z";
    const day = dayKey(Date.parse(told));
    const logged = async (args: Record<string, unknown>) => {
      const answer = await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 71.8, unit: "kg" }], day, told, ...args });
      expect(answer.isError).toBe(false);
      const id = (JSON.parse(answer.text) as { logged: Array<{ measurement: number }> }).logged[0]!.measurement;
      return (await readMeasured(root))!.measurements.find((m) => m.id === id)!;
    };
    // No time said: at the arrival, marked as time told, and told then.
    const arrival = await logged({});
    expect(arrival).toMatchObject({ date: day, time: timeOfDay(Date.parse(told)), time_basis: "message_received", at: new Date(told).toISOString() });
    // A time he said (or "just now", the arrival's) is his.
    expect(await logged({ time: "06:10" })).toMatchObject({ date: day, time: "06:10", time_basis: "user_stated", at: new Date(told).toISOString() });
    // Read from his recorded data at his word (a scale's record): that time, saying where.
    const scale = "a made-up scale's record: weighed 07:02";
    expect(await logged({ time: "07:02", timeSource: scale })).toMatchObject({ date: day, time: "07:02", time_basis: "data_recorded", time_source: scale });
    // His words put it earlier ("this morning"): on its day, with no time.
    expect(await logged({ untimed: true })).toMatchObject({ date: day, time: null, time_basis: null, at: new Date(told).toISOString() });
    // A day not the arrival's is untimed by itself.
    const before = await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72.1, unit: "kg" }], day: "2026-11-03", told });
    expect(JSON.parse(before.text).logged[0]).toMatchObject({ date: "2026-11-03", time: null, time_basis: null });
    // The page marks a time told apart from a stated one.
    const page = healthAnswer({ byHand: madeUpByHand(), imported: null, measured: await readMeasured(root), labs: [], today: "2026-11-20", peak: null, exercise: false });
    const labs = page.tests.find((t) => t.key === "weight")!.points.filter((p) => p.date === day).map((p) => p.lab);
    expect(labs).toEqual(expect.arrayContaining([`Self-measured, ${timeOfDay(Date.parse(told))} (time told)`, "Self-measured, 06:10", `Self-measured, 07:02 (from ${scale})`, "Self-measured"]));
    // Refused, logging nothing: a stated time with untimed, and an arrival still to come.
    const count = (await readMeasured(root))!.measurements.length;
    expect(await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72, unit: "kg" }], day, told, time: "06:10", untimed: true })).toEqual({ isError: true, text: "nothing logged: give a stated time or untimed, not both" });
    expect(await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72, unit: "kg" }], day, told: "2999-01-01T00:00:00Z" })).toMatchObject({ isError: true, text: expect.stringMatching(/still to come/) });
    expect((await readMeasured(root))!.measurements.length).toBe(count);
    // A bug in placing it is no refusal of what was asked: never told to the agent as one.
    placing.broken = true;
    try {
      const broken = await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72, unit: "kg" }], day, told }).catch((error: unknown) => ({ text: String(error), isError: true }));
      expect(broken.isError).toBe(true);
      expect(broken.text).not.toMatch(/^nothing logged/);
    } finally {
      placing.broken = false;
    }
    expect((await readMeasured(root))!.measurements.length).toBe(count);
    await client.close();
  });

  it("keeps two untimed measurements of a test on one day as two results", async () => {
    const client = await connect(writerKey);
    for (const value of [82.0, 82.6]) await call(client, "health_measurement_add", { measurements: [{ test: "weight", value, unit: "kg" }], day: "2026-11-05" });
    const page = healthAnswer({ byHand: madeUpByHand(), imported: null, measured: await readMeasured(root), labs: [], today: "2026-11-12", peak: null, exercise: false });
    expect(page.tests.find((t) => t.key === "weight")!.points.filter((p) => p.date === "2026-11-05").map((p) => p.value)).toEqual([82.0, 82.6]);
    await client.close();
  });

  it("logs in its call where a measurement told in the small hours went: the archive's day it was given, at the arrival's time; it answers the date it was taken", async () => {
    const client = await connect(writerKey);
    const late = wallClock("2026-11-13", "00:30");
    const small = await call(client, "health_measurement_add", { measurements: [{ test: "weight", value: 72.2, unit: "kg" }], day: "2026-11-12", told: new Date(late).toISOString() });
    expect(JSON.parse(small.text).logged[0]).toMatchObject({ date: "2026-11-13", time: "00:30", time_basis: "message_received" });
    expect(keys.calls({ agent: "rituals-agent", last: 1 })[0]?.arguments).toMatchObject({ op: "measurement_add", day: "2026-11-12", time: "00:30" });
    await client.close();
  });
});
