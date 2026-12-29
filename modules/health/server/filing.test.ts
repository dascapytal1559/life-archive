// Health's filing at the agents' door (filing.ts's health_document_file, health_results_add and health_treatment_add;
// filed.ts), served by the door itself over a folder of the test's own holding the made-up man's by-hand.json, driven
// by the official MCP client: a facts key is not offered them and start_here gives their rules; a key granted
// write:health files a made-up skin-prick sheet byte for byte into the health exports (the same file again is the
// same document), adds its results (a test several share, a wrong unit, a repeat, add nothing), records an
// immunotherapy with a photo of a dosing sheet attached, all shown on the page and in health_records, with no value in
// any answer or the call log; files that are no document, or the archive's own, are refused; and the command's remove
// takes a document out with its results and its copy.

import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MCP_PATH, testingDoor, testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { MADE_UP_DOSING_PNG, madeUpFiled, madeUpPrickSheet } from "../fixtures/filed.ts";
import { madeUpByHand } from "../fixtures/health.ts";
import { pdfFile } from "../fixtures/pdfFile.ts";
import health from "../module.ts";
import { healthAgents } from "./agents.ts";
import { FILED_EXPORTS, filedReadings, readFiled, removeFiled, sourceFolder } from "./filed.ts";
import { healthAnswer } from "./judge.ts";
import { BY_HAND_FILE, HEALTH_EXPORTS, healthDir, IMPORTED_FILE } from "./store.ts";

let root: string;
let outside: string;
let life: TestingLifeArchive;
let server: Server;
let url: string;
let keys: ReturnType<typeof testingDoor>["keys"];
let factsKey: string;
let writerKey: string;
const SHEET = pdfFile(madeUpPrickSheet());

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-health-filing-"));
  outside = await mkdtemp(join(tmpdir(), "life-archive-health-handed-"));
  await mkdir(healthDir(root), { recursive: true });
  await writeFile(join(healthDir(root), BY_HAND_FILE), JSON.stringify({ ...madeUpByHand(), treatments: [] }));
  await writeFile(join(outside, "Skin prick test.pdf"), SHEET);
  await writeFile(join(outside, "dosing sheet.png"), MADE_UP_DOSING_PNG);
  await writeFile(join(outside, "notes.txt"), "not a document");
  await writeFile(join(outside, "fake.pdf"), "not a PDF at all");
  life = await testingLifeArchive(root, { ...health, agents: (context) => healthAgents(context, { read: async (files) => new Map(files.map((f) => [f, []])) }) });
  const door = testingDoor(life);
  keys = door.keys;
  factsKey = keys.add("tester", [], Date.now());
  writerKey = keys.add("life-log", ["write:health"], Date.now());
  server = createServer((req, res) => void door.handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${MCP_PATH}`;
}, 60_000);

afterAll(async () => {
  server?.close();
  life?.close();
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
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

const page = async () => healthAnswer({ byHand: { ...madeUpByHand(), treatments: [] }, imported: null, filed: await readFiled(root), labs: [], today: "2026-11-16", peak: null, exercise: false });

describe("filing at the door", () => {
  it("is not offered to a facts key, and start_here gives the rules", async () => {
    const client = await connect(factsKey);
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const tool of ["health_document_file", "health_results_add", "health_treatment_add"]) expect(names).not.toContain(tool);
    const guide = (await call(client, "start_here", {})).text;
    expect(guide).toContain("`health_document_file` (a write, needs `write:health` (or `write`)");
    expect(guide).toContain("file original documents only");
    expect(guide).toMatch(/mark every reading you cannot read with certainty `uncertain`/);
    await client.close();
  });

  it("files a sheet, adds its results and records an immunotherapy with its dosing sheet, shown on the page and in health_records", async () => {
    const client = await connect(writerKey);
    const filed = await call(client, "health_document_file", {
      path: join(outside, "Skin prick test.pdf"), source: "Sample Allergy Clinic", date: "2025-06-10", kind: "test", notes: "Consent: Y. Antihistamines in the 48 hours before: N.",
    });
    expect(filed.isError, filed.text).toBe(false);
    const document = JSON.parse(filed.text) as { document: number; file: string; undo: string };
    expect(document.document).toBe(1);
    expect(document.file).toMatch(new RegExp(`^${FILED_EXPORTS}/\\d{4}-\\d{2}-\\d{2}/2025-06-10_Sample_Allergy_Clinic/Skin prick test\\.pdf$`));
    expect(await readFile(join(root, document.file))).toEqual(SHEET);
    expect(document.undo).toBe("npm run module -- health filed remove 1");
    // The same file again is the same document.
    const again = await call(client, "health_document_file", { path: join(outside, "Skin prick test.pdf"), source: "Sample Allergy Clinic", date: "2025-06-10", kind: "test" });
    expect(JSON.parse(again.text)).toMatchObject({ document: 1, replayed: expect.stringContaining("#1") });

    const results = await call(client, "health_results_add", {
      document: 1,
      results: [
        { test: "spt-histamine", printed: "Histamine", value: 6, unit: "mm" },
        { test: "Negative control (skin prick)", printed: "Negative control", value: 0, unit: "mm" },
        { test: "spt-rye-grass", printed: "Perennial rye", value: 7, unit: "mm", immunotherapy: 80, note: "circled" },
        { test: "spt-birch", printed: "Birch", text: "NA", uncertain: "hand-written mark, unclear" },
        { test: "spt-dust-mite", printed: "European dust mite", value: 9, unit: "mm" },
      ],
    });
    expect(results.isError, results.text).toBe(false);
    expect(JSON.parse(results.text)).toEqual({
      added: [
        { result: 2, test: "spt-histamine", date: "2025-06-10" },
        { result: 3, test: "spt-negative", date: "2025-06-10" },
        { result: 4, test: "spt-rye-grass", date: "2025-06-10" },
        { result: 5, test: "spt-birch", date: "2025-06-10", uncertain: true },
        { result: 6, test: "spt-dust-mite", date: "2025-06-10" },
      ],
      undo: "npm run module -- health filed remove 2 3 4 5 6",
    });
    expect(results.text).not.toMatch(/"value"|circled|\b7\b/);

    const treatment = await call(client, "health_treatment_add", { system: "Allergy", what: "Sample immunotherapy, dust mite", since: "2025-09", tests: ["spt-dust-mite"] });
    expect(JSON.parse(treatment.text)).toEqual({ treatment: 7, undo: "npm run module -- health filed remove 7" });
    const dosing = await call(client, "health_document_file", { path: join(outside, "dosing sheet.png"), source: "Sample Allergy Clinic", date: "2025-10-02", kind: "treatment", attachTo: 7 });
    expect(JSON.parse(dosing.text)).toMatchObject({ document: 8, attachedTo: 7 });

    const answer = await page();
    const rye = answer.tests.find((t) => t.key === "spt-rye-grass")!;
    expect(rye).toMatchObject({ status: "out", points: [expect.objectContaining({ value: 7, lab: "Sample Allergy Clinic", immunotherapy: 80, note: "circled", filed: 4 })] });
    expect(answer.tests.find((t) => t.key === "spt-dust-mite")).toMatchObject({ status: "treated", treatment: "Sample immunotherapy, dust mite, since Sep 2025" });
    expect(answer.records.treatments).toEqual([expect.objectContaining({ what: "Sample immunotherapy, dust mite", filed: 7, sources: [expect.stringMatching(/dosing sheet\.png$/)] })]);

    const found = JSON.parse((await call(client, "health_records", { query: ["skin prick", "immunotherapy"] })).text) as { records: Array<Record<string, unknown>> };
    expect(found.records.find((r) => r.test === "spt-birch")).toMatchObject({ kind: "lab", result: "NA", uncertain: "hand-written mark, unclear", filed: 5 });
    expect(found.records.find((r) => r.test === "spt-rye-grass")).toMatchObject({ immunotherapy: "80%" });
    expect(found.records.find((r) => r.kind === "treatment")).toMatchObject({ name: "Sample immunotherapy, dust mite", filed: 7, tests: ["Dust mite, European (D. pteronyssinus) (skin prick)"] });
    const documents = JSON.parse((await call(client, "health_records", { kind: ["document"] })).text) as { records: Array<Record<string, unknown>> };
    expect(documents.records.find((r) => r.filed === 1)).toMatchObject({ date: "2025-06-10", lab: "Sample Allergy Clinic", read: "filed", documentKind: "test", notes: expect.stringContaining("Consent"), records: 5 });

    // The call log keeps what each call was about, never a value or a note.
    const log = keys.calls({ agent: "life-log" });
    expect(log.find((c) => c.tool === "health_results_add")).toMatchObject({ access: "write", ok: true, arguments: { op: "results_add", document: 1 } });
    expect(JSON.stringify(log)).not.toMatch(/circled|Consent|hand-written/);
    await client.close();
  });

  it("adds nothing for a test several share, a unit not the test's, a repeat, or no filed document", async () => {
    const client = await connect(writerKey);
    const before = (await readFiled(root))!.results.length;
    const vague = await call(client, "health_results_add", { document: 1, results: [{ test: "Cat", printed: "Cat", value: 8, unit: "mm" }] });
    expect(vague).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing added: "Cat" names several tests; it might be: .*ige-cat .*spt-cat/) });
    // An allergen's name as a lab prints it is its specific IgE's, never a skin prick's: a mark in words would go to the wrong test.
    const printedName = await call(client, "health_results_add", { document: 1, results: [{ test: "Perennial rye grass", printed: "Perennial rye grass", text: "NA" }] });
    expect(printedName).toMatchObject({ isError: true, text: expect.stringMatching(/^nothing added: "Perennial rye grass" names several tests; it might be: .*ige-rye-grass .*spt-rye-grass/) });
    const unit = await call(client, "health_results_add", { document: 1, results: [{ test: "spt-cat", printed: "Cat", value: 0.8, unit: "cm" }] });
    expect(unit).toMatchObject({ isError: true, text: "nothing added: spt-cat is in mm, not cm: give it in its test's unit." });
    const repeat = await call(client, "health_results_add", { document: 1, results: [{ test: "spt-cat", printed: "Cat", value: 2, unit: "mm" }, { test: "spt-rye-grass", printed: "Perennial rye", value: 7, unit: "mm" }] });
    expect(repeat).toMatchObject({ isError: true, text: expect.stringMatching(/document #1 has a result for spt-rye-grass on 2025-06-10 already \(#4/) });
    const nowhere = await call(client, "health_results_add", { document: 99, results: [{ test: "spt-cat", printed: "Cat", value: 2, unit: "mm" }] });
    expect(nowhere).toMatchObject({ isError: true, text: expect.stringMatching(/#99 is no filed document/) });
    expect((await readFiled(root))!.results.length).toBe(before);
    const otherSystem = await call(client, "health_treatment_add", { system: "allergy", what: "Something", since: "2025-09", tests: ["ferritin"] });
    expect(otherSystem).toMatchObject({ isError: true, text: "nothing recorded: ferritin is no Allergy test." });
    await client.close();
  });

  it("reads a result filed before the catalogue knew its printed name as the test that has it now, unless that test could not hold it", () => {
    const filed = madeUpFiled();
    const like = filed.results[0];
    const kept = (id: number, test: string, printed: string, value: number, unit: string) => ({ ...like, id, test: `unknown:${test}`, printed, value, unit });
    filed.results = [
      kept(90, "+hba1c(ifcc)-roche", "+HbA1c (IFCC) - Roche", 37, "mmol/mol"),
      kept(91, "estimatedaverageglucose", "Estimated Average Glucose", 6.2, "mmol/L"),
      // A skin prick's sheet prints an allergen as its specific IgE is printed; a wheal in mm is no IgE.
      kept(92, "catepithelium", "Cat epithelium", 4, "mm"),
    ];
    expect(filedReadings(filed).map((r) => r.test)).toEqual(["hba1c", "glucose-average", "unknown:catepithelium"]);
  });

  it("refuses what is no document, a file of the archive's own, a Photos library's and a day to come", async () => {
    const client = await connect(writerKey);
    const file = (path: string, date = "2025-06-10") => call(client, "health_document_file", { path, source: "Sample Allergy Clinic", date, kind: "other" });
    expect(await file("Skin prick test.pdf")).toMatchObject({ isError: true, text: expect.stringMatching(/full path/) });
    expect(await file(join(outside, "notes.txt"))).toMatchObject({ isError: true, text: expect.stringMatching(/a PDF or a picture/) });
    expect(await file(join(outside, "fake.pdf"))).toMatchObject({ isError: true, text: expect.stringMatching(/is not the \.pdf file its name says/) });
    expect(await file(join(outside, "missing.pdf"))).toMatchObject({ isError: true, text: expect.stringMatching(/there is no file/) });
    expect(await file(join(root, healthDir(root).slice(root.length + 1), BY_HAND_FILE))).toMatchObject({ isError: true, text: expect.stringMatching(/archive's own folder/) });
    const library = join(outside, "made-up.photoslibrary", "originals");
    await mkdir(library, { recursive: true });
    await writeFile(join(library, "IMG.png"), MADE_UP_DOSING_PNG);
    expect(await file(join(library, "IMG.png"))).toMatchObject({ isError: true, text: expect.stringMatching(/Photos library/) });
    expect(await file(join(outside, "Skin prick test.pdf"), "2999-01-01")).toMatchObject({ isError: true, text: expect.stringMatching(/no day before tomorrow/) });
    await client.close();
  });

  it("takes a document out with its results, its attachments and its copy, by the command's remove", async () => {
    const before = (await readFiled(root))!;
    const sheet = before.documents.find((d) => d.id === 1)!.file;
    const dosing = before.documents.find((d) => d.id === 8)!.file;
    const { removed, deleted } = await removeFiled(root, [1, 8]);
    expect(removed.map((r) => `${r.kind} ${r.id}`)).toEqual(["document 1", "result 2", "result 3", "result 4", "result 5", "result 6", "document 8", "attachment 9"]);
    expect(deleted).toEqual([sheet, dosing]);
    await expect(stat(join(root, sheet))).rejects.toThrow();
    expect(await readFile(join(outside, "Skin prick test.pdf"))).toEqual(SHEET);
    const after = (await readFiled(root))!;
    expect(after).toMatchObject({ documents: [], results: [], attachments: [], treatments: [expect.objectContaining({ id: 7 })] });
  });
});

describe("filing's edges", () => {
  it("refuses text that is only spaces, naming what is blank and keeping nothing", async () => {
    const client = await connect(writerKey);
    await writeFile(join(outside, "blank cases.pdf"), pdfFile([[...madeUpPrickSheet()[0], [["Blank cases", 62]]]]));
    const sheet = { path: join(outside, "blank cases.pdf"), date: "2025-06-10", kind: "test" };
    const document = (JSON.parse((await call(client, "health_document_file", { ...sheet, source: "Sample Allergy Clinic" })).text) as { document: number }).document;
    const before = await readFiled(root);
    for (const [blank, tool, args] of [
      ["source", "health_document_file", { ...sheet, source: "   " }],
      ["path", "health_document_file", { ...sheet, path: "  ", source: "Sample Allergy Clinic" }],
      ["printed", "health_results_add", { document, results: [{ test: "spt-cat", printed: "  ", value: 2, unit: "mm" }] }],
      ["text", "health_results_add", { document, results: [{ test: "spt-cat", printed: "Cat", text: "  " }] }],
      ["uncertain", "health_results_add", { document, results: [{ test: "spt-cat", printed: "Cat", value: 2, unit: "mm", uncertain: " " }] }],
      ["what", "health_treatment_add", { system: "allergy", what: "  ", since: "2025-09" }],
    ] as const) {
      const answer = await call(client, tool, args);
      expect(answer.isError, `${blank}: ${answer.text}`).toBe(true);
      expect(answer.text).toMatch(new RegExp(`\\b${blank}\\b`));
      expect(answer.text).not.toMatch(/^nothing \w+: (document|result|treatment) \d+:/);
    }
    expect(await readFiled(root)).toEqual(before);
    await removeFiled(root, [document]);
    await client.close();
  });

  it("names the copy of a link by the file it links to", async () => {
    const client = await connect(writerKey);
    await symlink(join(outside, "Skin prick test.pdf"), join(outside, "link to the sheet"));
    const filed = JSON.parse((await call(client, "health_document_file", { path: join(outside, "link to the sheet"), source: "Sample Allergy Clinic", date: "2025-06-10", kind: "test" })).text) as { document: number; file: string };
    expect(basename(filed.file)).toBe("Skin prick test.pdf");
    await removeFiled(root, [filed.document]);
    await client.close();
  });

  it("keeps a treatment with its tests in another order as the same one", async () => {
    const client = await connect(writerKey);
    const first = JSON.parse((await call(client, "health_treatment_add", { system: "allergy", what: "Sample immunotherapy, grasses", since: "2025-10", tests: ["spt-timothy-grass", "spt-rye-grass"] })).text) as { treatment: number };
    const again = JSON.parse((await call(client, "health_treatment_add", { system: "allergy", what: "Sample immunotherapy, grasses", since: "2025-10", tests: ["spt-rye-grass", "spt-timothy-grass"] })).text) as { treatment: number; replayed?: string };
    expect(again).toMatchObject({ treatment: first.treatment, replayed: expect.stringContaining(`#${first.treatment}`) });
    expect((await readFiled(root))!.treatments.filter((t) => t.what === "Sample immunotherapy, grasses")).toHaveLength(1);
    await removeFiled(root, [first.treatment]);
    await client.close();
  });

  it("refuses a copy of an export PDF whose results the import reads, naming it; files one the import leaves unread, a picture, and the same day's other report", async () => {
    const client = await connect(writerKey);
    const folder = join(HEALTH_EXPORTS[1], "2026-10-15");
    const exported = (name: string) => join(folder, name);
    const sheet = (words: string) => pdfFile([[...madeUpPrickSheet()[0], [[words, 62]]]]);
    const read = sheet("Lab's own copy"), unread = sheet("A layout no reader knows"), picture = Buffer.concat([MADE_UP_DOSING_PNG, Buffer.from("another photo")]);
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, exported("Read report.pdf")), read);
    await writeFile(join(root, exported("Unread sheet.pdf")), unread);
    await writeFile(join(root, exported("Photo.png")), picture);
    // As the import leaves them: the first read for its results, the second not (and a picture, which it never reads, said read).
    await writeFile(join(healthDir(root), IMPORTED_FILE), JSON.stringify({ version: 1, importedAt: "2026-10-15T00:00:00.000Z", readings: [], files: [
      { path: exported("Read report.pdf"), read: "report" }, { path: exported("Unread sheet.pdf"), read: "unread" }, { path: exported("Photo.png"), read: "report" },
    ] }));
    await writeFile(join(outside, "Downloaded report.pdf"), read);
    await writeFile(join(outside, "Downloaded sheet.pdf"), unread);
    await writeFile(join(outside, "Downloaded photo.png"), picture);
    await writeFile(join(outside, "Other report.pdf"), sheet("Another report"));
    const file = (name: string) => call(client, "health_document_file", { path: join(outside, name), source: "Sample Allergy Clinic", date: "2025-08-01", kind: "lab-report" });
    const before = (await readFiled(root))!.documents.length;
    expect(await file("Downloaded report.pdf")).toEqual({ isError: true, text: `nothing filed: the same file is in the health exports already, as ${exported("Read report.pdf")}, and its results are read into the record from there` });
    expect((await readFiled(root))!.documents.length).toBe(before);
    const filed: number[] = [];
    for (const name of ["Downloaded sheet.pdf", "Downloaded photo.png", "Other report.pdf"]) {
      const answer = await file(name);
      expect(answer.isError, `${name}: ${answer.text}`).toBe(false);
      filed.push((JSON.parse(answer.text) as { document: number }).document);
    }
    expect(new Set(filed).size).toBe(3);
    await removeFiled(root, filed);
    await rm(join(root, HEALTH_EXPORTS[1]), { recursive: true, force: true });
    await rm(join(healthDir(root), IMPORTED_FILE), { force: true });
    await client.close();
  });

  it("names a source's folder by its letters, accents dropped", () => {
    expect(sourceFolder("Clínica Alergia Señora")).toBe("Clinica_Alergia_Senora");
    expect(sourceFolder("Sample Allergy Clinic")).toBe("Sample_Allergy_Clinic");
  });

  it("reads each of two sheets of one clinic's day against its own controls, keeping both", async () => {
    const client = await connect(writerKey);
    const day = "2025-07-01";
    await writeFile(join(outside, "first sheet.pdf"), pdfFile([[...madeUpPrickSheet()[0], [["First sheet", 62]]]]));
    await writeFile(join(outside, "second sheet.pdf"), pdfFile([[...madeUpPrickSheet()[0], [["Second sheet", 62]]]]));
    const file = async (name: string) => (JSON.parse((await call(client, "health_document_file", { path: join(outside, name), source: "Sample Allergy Clinic", date: day, kind: "test" })).text) as { document: number }).document;
    const add = async (document: number, histamine: number) =>
      (JSON.parse((await call(client, "health_results_add", { document, results: [
        { test: "spt-histamine", printed: "Histamine", value: histamine, unit: "mm" },
        { test: "spt-negative", printed: "Negative control", value: 0, unit: "mm" },
        { test: "spt-cat", printed: "Cat", value: 5, unit: "mm" },
      ] })).text) as { added: Array<{ result: number; test: string }> }).added.find((r) => r.test === "spt-cat")!.result;
    const first = await file("first sheet.pdf");
    const second = await file("second sheet.pdf");
    // The first sheet's histamine made no wheal, so it is invalid; the second's did.
    const invalidCat = await add(first, 0);
    const validCat = await add(second, 6);
    const cats = (await page()).tests.find((t) => t.key === "spt-cat")!.points.filter((p) => p.date === day);
    expect(cats.map((p) => p.filed).sort()).toEqual([invalidCat, validCat].sort());
    expect(cats.find((p) => p.filed === invalidCat)).toMatchObject({ status: "unjudged", alsoAs: [] });
    expect(cats.find((p) => p.filed === validCat)!.status).not.toBe("unjudged");
    await removeFiled(root, [first, second]);
    await client.close();
  });
});
