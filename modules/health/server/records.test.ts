// Health's reads at the agents' door (agents.ts's health_records and health_document; records.ts, documents.ts), served
// by the door itself over the made-up man's records (../fixtures/health.ts) and driven by the official MCP client: a key
// with no grant is offered both and start_here lists them; a search finds his allergy results by their system, a
// marker's name, a word only the report's text holds and its file's name, with the values, ranges and sources; kinds,
// days and the limit narrow it; a document reads whole or by page, and nothing outside the health exports reads; and
// when no PDF reader can run, the search says so and still answers by names. The PDFs are read by a reader that answers
// their made-up pages, so it runs on every machine; the last test reads one through the real reader where there is one.

import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpPdfs, MADE_UP_EXPORT, MADE_UP_MHR_FILES, MADE_UP_TRANSCRIBED, writeMadeUpHealth } from "../fixtures/health.ts";
import health from "../module.ts";
import { healthAgents } from "./agents.ts";
import { dayInPath, documentTexts, type PdfReader } from "./documents.ts";
import { PDF_READER, readPdfLines } from "./pdf.ts";
import { holdsAny, limitsText } from "./records.ts";

let root: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let key: string;

const RAST = join(MADE_UP_EXPORT, "2026-02-18_Sample_Pathology", "SE-MPS_RAST.pdf");

/** Reads the made-up PDFs as their pages,. */
const madeUpReader: PdfReader = async (files) => {
  const pages = new Map(madeUpPdfs(root).map((pdf) => [pdf.file, pdf.pages]));
  return new Map(files.map((file) => [file, pages.get(file) ?? []]));
};

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-medical-records-"));
  await writeMadeUpHealth(root, madeUpReader);
  life = await testingLifeArchive(root, { ...health, agents: (context) => healthAgents(context, { read: madeUpReader }) });
  const door = testingDoor(life);
  key = door.keys.add("logger", [], Date.now());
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

let client: Client;
beforeAll(async () => {
  client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
}, 60_000);
afterAll(async () => client?.close());

async function call(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args });
  return { text: (result.content as Array<{ text: string }>).map((c) => c.text).join("\n"), isError: result.isError === true };
}

interface Found {
  found: number;
  records: Array<Record<string, unknown> & { kind: string; date: string | null; name: string; sources: string[] }>;
  more?: string;
  documentText?: string;
}

const search = async (args: Record<string, unknown>): Promise<Found> => {
  const answer = await call("health_records", args);
  expect(answer.isError, answer.text).toBe(false);
  return JSON.parse(answer.text) as Found;
};

describe("health_records", () => {
  it("is offered to a key with no grant, and start_here lists both reads", async () => {
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["health_records", "health_document"]));
    expect(names).not.toContain("health_measurement_add");
    const guide = (await call("start_here", {})).text;
    expect(guide).toContain("`health_records`");
    expect(guide).toContain("`health_document`");
  });

  it("finds the allergy results by their system, with value, unit, range, status, treatment and source, and the report that holds them", async () => {
    const { found, records } = await search({ query: "allergy" });
    const results = records.filter((r) => r.kind === "lab");
    // The specific IgE results, and the skin-prick sheet a made-up agent filed (../fixtures/filed.ts).
    expect(results.filter((r) => String(r.test).startsWith("ige-")).map((r) => r.name).sort()).toEqual(["Alternaria mould (specific IgE)", "Cat (specific IgE)"]);
    expect(results.filter((r) => String(r.test).startsWith("spt-"))).toHaveLength(8);
    expect(records.filter((r) => r.kind === "treatment").map((r) => r.name).sort()).toEqual(["Sample immunotherapy, dust mite", "Sample treatment"]);
    const cat = results.find((r) => r.test === "ige-cat")!;
    expect(cat).toMatchObject({ date: "2026-02-18", system: "Allergy", result: "2.4 kU/L", printed: "Cat epithelium", lab: "Sample Pathology", treatment: "Sample treatment, since Aug 2025" });
    expect(cat.sources).toEqual([`${RAST} p1`]);
    expect(cat.alsoAs).toEqual(["class II", "Moderate"]);
    expect(typeof cat.status).toBe("string");
    expect(found).toBe(records.length);
  });

  it("finds them by a marker's name, and a report by a word only its text or its name holds, with the matching lines", async () => {
    expect((await search({ query: "specific ige", kind: ["lab"] })).records.map((r) => r.test).sort()).toEqual(["ige-alternaria", "ige-cat"]);
    const byText = await search({ query: "RAST", kind: ["document"] });
    expect(byText.records).toEqual([
      expect.objectContaining({ kind: "document", date: "2026-02-18", name: RAST, lab: "Sample Pathology", read: "report", records: 2, sources: [RAST] }),
    ]);
    expect((byText.records[0].lines as Array<{ page: number; line: string }>).map((l) => l.page)).toContain(1);
    expect((byText.records[0].lines as Array<{ line: string }>).every((l) => /rast/i.test(l.line))).toBe(true);
    // Several words are any of them; a word nothing holds finds nothing.
    const either = await search({ query: ["zebra pollen", "alternaria"] });
    expect(either.records.some((r) => r.test === "ige-alternaria")).toBe(true);
    expect(await search({ query: "zebra pollen" })).toEqual({ found: 0, records: [] });
  });

  it("narrows by kind and days, newest first, and says how many more past the limit", async () => {
    const scans = await search({ kind: ["scan"] });
    expect(new Set(scans.records.map((r) => r.kind))).toEqual(new Set(["scan"]));
    expect(scans.records.map((r) => r.test)).toEqual(expect.arrayContaining(["weight", "bmd-z-spine"]));
    const assessment = await search({ kind: ["assessment"] });
    expect(assessment.records.map((r) => r.name)).toEqual(expect.arrayContaining(["Blood pressure, systolic", "VO₂ max", "Biological age"]));
    const { physical, earlierPhysical } = MADE_UP_TRANSCRIBED;
    expect(assessment.records.filter((r) => r.name === "Biological age").map((r) => r.sources[0])).toEqual([`${physical} p3`, `${earlierPhysical} p3`]);
    const others = await search({ kind: ["immunisation", "medicine", "service", "pbs"], from: "2025-01-01", to: "2025-12-31" });
    expect(others.records.map((r) => [r.kind, r.date])).toEqual([
      ["medicine", "2025-04-23"],
      ["immunisation", "2025-04-22"],
      ["medicine", "2025-04-22"],
      ["service", "2025-04-22"],
    ]);
    const everything = await search({ limit: 3 });
    expect(everything.records).toHaveLength(3);
    expect(everything.found).toBeGreaterThan(3);
    expect(everything.more).toMatch(/^\d+ more: narrow with kind, from or to/);
    const days = everything.records.map((r) => r.date!);
    expect([...days].sort().reverse()).toEqual(days);
    expect((await call("health_records", { from: "2026-02-01", to: "2026-01-01" })).text).toBe("to (2026-01-01) is before from (2026-02-01)");
  });

  it("finds a treatment begun in a month by any days that meet that month", async () => {
    const treated = async (from: string, to: string) => (await search({ kind: ["treatment"], from, to })).records.map((r) => [r.name, r.date]);
    // The made-up immunotherapy began in September 2025 (../fixtures/filed.ts), its day not known.
    const september = [["Sample immunotherapy, dust mite", "2025-09"]];
    expect(await treated("2025-09-01", "2025-09-30")).toEqual(september);
    expect(await treated("2025-09-30", "2025-12-31")).toEqual(september);
    expect(await treated("2025-09-15", "2025-09-15")).toEqual(september);
    expect(await treated("2025-10-01", "2025-12-31")).toEqual([]);
    expect(await treated("2025-08-31", "2025-08-31")).toEqual([["Sample treatment", "2025-08"]]);
  });

  it("lists every document of the exports, dated by its records or its folder", async () => {
    const { records } = await search({ kind: ["document"], limit: 300 });
    const files = records.map((r) => r.name);
    expect(files).toEqual(expect.arrayContaining([RAST, MADE_UP_MHR_FILES.immunisations, MADE_UP_TRANSCRIBED.scan]));
    expect(records.find((r) => r.name === MADE_UP_MHR_FILES.view)).toMatchObject({ read: "skipped" });
    expect(records.find((r) => r.name === MADE_UP_TRANSCRIBED.scan)).toMatchObject({ read: "by-hand", date: "2026-02-20", lab: "Sample Imaging", records: 5 });
  });

  it("answers by names alone, and says why, when the documents' text cannot be read", async () => {
    // A reader of its own, so nothing another test read is kept for it.
    const broken: PdfReader = () => Promise.reject(new Error("swift is not installed: reading a PDF needs it (xcode-select --install)"));
    const tool = healthAgents({ folder: root }, { read: broken }).tools.find((t) => t.name === "health_records")!;
    const { records, documentText } = (await Effect.runPromise(tool.run({ query: "allergy" } as never, { agent: "logger", grants: [] }) as Effect.Effect<unknown>)) as Found;
    expect(documentText).toMatch(/^the documents' text could not be read, so only their names were searched: swift is not installed/);
    expect(records.map((r) => r.test)).toEqual(expect.arrayContaining(["ige-cat", "ige-alternaria"]));
  });
});

describe("health_document", () => {
  it("reads a document whole, or one page, as health_records names it", async () => {
    const whole = await call("health_document", { file: `${RAST} p1` });
    expect(whole.isError, whole.text).toBe(false);
    const read = JSON.parse(whole.text) as { name: string; date: string; records: number; pages: number; text: Array<{ page: number; lines: string[] }> };
    expect(read).toMatchObject({ kind: "document", name: RAST, date: "2026-02-18", records: 2, pages: read.text.length });
    expect(read.text[0].lines.join("\n")).toMatch(/Cat epithelium {2}2\.40 {2}kU\/L/);
    const one = JSON.parse((await call("health_document", { file: RAST, page: 1 })).text) as { text: unknown[] };
    expect(one.text).toHaveLength(1);
    expect(await call("health_document", { file: RAST, page: 99 })).toEqual({ isError: true, text: `${RAST} has ${read.pages} page${read.pages === 1 ? "" : "s"}` });
  });

  it("reads nothing outside the health exports' documents", async () => {
    for (const file of ["core.sqlite", "modules/health/by-hand.json", `${MADE_UP_EXPORT}/../../../core.sqlite`]) {
      expect(await call("health_document", { file })).toMatchObject({ isError: true, text: expect.stringMatching(/is no document of the medical record/) });
    }
  });
});

describe("the documents' pieces", () => {
  it("date a file by its folder below the export's own date, write an interval as words, and match words where they begin", () => {
    expect(dayInPath("platform-exports/everlab/2026-10-15/2017-03-16_Sample_Lab/ESR.pdf")).toBe("2017-03-16");
    expect(dayInPath("platform-exports/everlab/2026-10-15/README.pdf")).toBeNull();
    expect(dayInPath("platform-exports/my-health-record/2026-10-20/pathology/01-hep-2025-09-17-view.pdf")).toBe("2025-09-17");
    expect(limitsText({ low: 3.5, high: 5.2, lowOpen: false, highOpen: false })).toBe("3.5–5.2");
    expect(limitsText({ low: null, high: 5.2, lowOpen: false, highOpen: true })).toBe("< 5.2");
    expect(limitsText({ low: 1, high: null, lowOpen: false, highOpen: false })).toBe("≥ 1");
    expect(limitsText(null)).toBeNull();
    expect(holdsAny("S Ferritin:", ["ferr"])).toBe(true);
    expect(holdsAny("Cat (specific IgE)", ["ige"])).toBe(true);
    expect(holdsAny("Hepatitis B surface antigen", ["ige", "gen"])).toBe(false);
    expect(holdsAny("Lipoprotein (a)", ["(a)"])).toBe(true);
  });

  const hasPdfReader = spawnSync(PDF_READER, [PDF_READER === "swift" ? "--version" : "-v"], { stdio: "ignore" }).error === undefined;
  it.skipIf(!hasPdfReader)(`read a made-up report's text through ${PDF_READER}`, async () => {
    const texts = await documentTexts(root, [RAST], readPdfLines);
    expect(texts.get(RAST)!.flat().join("\n")).toMatch(/Cat epithelium/);
  }, 120_000);
});
