// npm run check-demo [-- --out <dir>]: whether a built demo (build.ts, which runs this last and fails on what it finds)
// is fit to publish (docs/demo.md): made of what a demo is made of, and holding nothing of a real archive.
//
//   1. Only a demo's files: the pages (index.html, 404.html and their assets/), the site's _redirects, _headers,
//      404.html and _worker.js, the recorded answers (demo-data/answers/), the copied made-up databases (demo-data/db/, gzipped), and
//      the files the server answered at their own paths (under the routes': /api/, and api/ under each
//      module's page of its own the build holds, sdk/demo.ts's demoApiPaths).
//      No raw database, log, record or settings file anywhere; no file over Cloudflare Pages' 25 MiB, and no more than
//      its 20,000.
//   2. Nothing the privacy scan stops (server/privacyScan/scan.ts): every file's text and every text value of
//      every copied database, scanned with the private names and terms of every named archive that gives them. Every
//      named archive that gives none (a folder that holds no module data, as an empty folder or a build server's, or
//      one that is not there at all) is said in a WARNING line naming it, whatever the others gave: for it the scan
//      has the patterns alone (emails, phone numbers, hosts, addresses, this machine's names). Each finding says where
//      and by which rule, never what it matched. With no archive's folder named at all, the check refuses
//      (UNNAMED_REFUSAL). A word a module says a column of its database writes (ownValuesOf) is not this machine's name
//      where it is that column's whole value; anywhere else it still is.
//   3. No file byte for byte any file in an archive's folder (each named), whatever it is called (where there is one), but the
//      demo's own: the build checked, where it is built in that folder, and the builds
//      with real data for this Mac alone (demo-builds/) but what their marks name as real: in a build with a module's
//      real data, the databases and answers it reaches (realData.ts's reachOf: what that module declares of its own, and
//      what each module asking a service it hands that data on through declares of theirs, of the modules installed),
//      compared as the archive's, but what is the same bytes as a file of that build they do not reach (the made-up
//      data's, as an answer every one of a kind gives alike);
//      the rest of such a build is the made-up data's, as in any build. A working folder of a build with real data
//      there (it holds the real store) stops the check: while the process it is named by runs (named, as another may have taken its
//      number), or until it is removed when that process is gone.
//   4. No real data: a build made with a module's real snapshot or its owner's settings (realData.ts's mark) is refused, whatever else it holds.
//   5. Its pictures, by the rules of every file about to be public (server/privacyScan/pictures.ts): a PNG, JPEG or WebP carrying anything beside its
//      pixels and how to show them (text, EXIF, XMP, a profile), or that cannot be walked to its end, is a problem, and
//      so is a file named as a picture that is none; each picture embedded in a text file as a base64 data: address is
//      decoded and judged the same way, at the address. A plain picture's pixels cannot be read here, so it is named for
//      a person to look at (`pictures`, and the command's last lines), never a problem.

import "../../server/onPinnedNode.ts";
import "../../server/onSettings.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { answerFile, databaseFile, demoApiPaths, DEMO_DATA } from "../../sdk/demo.ts";
import { archivesOf } from "../../server/dataHome.ts";
import { FILE_RULES, scanText } from "../../server/privacyScan/files.ts";
import { type ArchivePrivacy, madeUpLine, privacyOfArchives } from "../../server/privacyScan/names.ts";
import { pictureOf, pictureRule, type Picture } from "../../server/privacyScan/pictures.ts";
import { lineAndColumn, RULES } from "../../server/privacyScan/scan.ts";
import { isModuleId, keptBeside, modulesFolder } from "../../server/modules/installed.ts";
import { readLeftExports } from "../../server/archive/nasExports.ts";
import { listedPaths, pathOf, reachedBy, reachOf, realIds, REAL_BUILDS_FOLDER, REAL_DATA_MARK, realDataOf, realDataWhat, realOfMark, realScratches, stillBuildingLine, type DemoModule } from "./realData.ts";
import { WORKER_FILE } from "./oneAddress.ts";

/** A plain picture of a demo, for a person to look at: by its path, or, embedded in a text file as a data: address, by <file>@<line>:<column> and decoded. */
export interface DemoPicture {
  readonly name: string;
  readonly decoded?: Picture & { readonly bytes: Buffer };
}

/** The most pictures of one folder the line names one by one; past it, the folder is named with how many it holds. */
const NAMED_IN_A_FOLDER = 20;

/**
 * The line that names a demo's plain pictures for a person to look at, each embedded one by <file>@<line>:<column>; a
 * folder holding more than NAMED_IN_A_FOLDER of them (the photos module's made-up library's small pictures) named once,
 * as `<folder>/* (<how many>)`, so the line stays one a person reads.
 */
export function picturesLine(pictures: readonly DemoPicture[]): string {
  const byFolder = new Map<string, string[]>();
  for (const { name } of pictures) {
    const folder = name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), name]);
  }
  const named = [...byFolder].flatMap(([folder, names]) => (names.length > NAMED_IN_A_FOLDER ? [`${folder}/* (${names.length})`] : names));
  return `${pictures.length} ${pictures.length === 1 ? "picture" : "pictures"} not read, for a person to look at: ${named.join(", ")}${pictures.some((picture) => picture.decoded) ? " (one named <file>@<line>:<column> is embedded there as a data: address)" : ""}.`;
}

/** Cloudflare Pages' limits: a file's size and a site's files. */
const MOST_BYTES = 25 * 1024 * 1024;
const MOST_FILES = 20_000;

/** Why a demo is refused when no archive's folder is named for the checkout it is checked from. */
export const UNNAMED_REFUSAL =
  "no archive's folder is named for this checkout (LIFE_ARCHIVE_DATA, in the environment or its .env.local), so the demo cannot be checked against the archive's private names: name the archive's folder, or an empty folder for a demo of made-up data alone";

/** The line a build or check says, loudly, when it ran without the archive's names. */
export const uncheckedLine = (note: string): string => `WARNING: the demo was checked without the private names of an archive named: ${note}. Where that archive is a real one, the check did not look for its names: name it where its names can be read (LIFE_ARCHIVE_DATA), and check again.`;

/** Every file under `dir`, by its path from it. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name))).sort();
}

/**
 * Which of a demo's files `path` is (see the top), or null for none: `apis` are the routes the build's pages ask
 * (demoApiPaths: the archive's alone unless given the build's module pages, as modulePagesOf finds them).
 */
export function kindOf(path: string, apis: readonly string[] = demoApiPaths([])): "site" | "page" | "answer" | "database" | "served" | null {
  if (/(?:^|\/)\.env|\.sqlite\d?(?:-|$)|\.(?:log|jsonl)$/.test(path)) return null;
  if (["_redirects", "_headers", "404.html", WORKER_FILE].includes(path)) return "site";
  const data = DEMO_DATA.slice(1);
  if (path === `${data}/answers.json` || new RegExp(`^${data}/answers/[0-9a-f]{14}\\.json$`).test(path)) return "answer";
  if (path.startsWith(`${data}/db/`)) return path.endsWith(".gz") ? "database" : null;
  if (apis.some((api) => path.startsWith(api.slice(1)))) return "served";
  // The console's page at the root, every page's built files in assets/, and a module's page of its own one step under
  // pages/ (pages/<id>/), with its 404.html.
  if (/^(?:index\.html|assets\/[\w.-]+\.(?:m?js|css|wasm|svg|png|jpg|webp|woff2?|ttf)|pages\/[a-z0-9-]+\/(?:index|404)\.html)$/.test(path)) return "page";
  return null;
}

/**
 * The rules that read only a shape of digits, which compiled code is full of (a minifier writes a hash's hex constants
 * as digits): left out for the pages' compiled code, built from the repository the night's privacy check reads and
 * its packages; a real number the archive holds is still the dictionary's (accountId).
 */
const DIGIT_SHAPES: ReadonlySet<string> = new Set([RULES.phone, RULES.ip]);
const isCompiled = (path: string) => /^assets\/[\w.-]+\.(?:m?js|css)$/.test(path);

/** A file read as text, for the scan: its bytes as UTF-8, any that are not shown as nothing. */
const textOf = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(bytes).replaceAll("�", " ");

/**
 * What the module whose copied database is at `path` says its columns write that may also be a computer's account or host
 * name: its not-names.json's `columns` (docs/modules.md), each "<table>.<column>" with its whole values. By the column,
 * not the word: on a computer whose account has that name, the name anywhere else in the demo is a leak.
 */
function ownValuesOf(path: string): Readonly<Record<string, unknown>> {
  const id = new RegExp(`^${DEMO_DATA.slice(1)}/db/modules/([^/]+)/`).exec(path)?.[1];
  if (id === undefined || !isModuleId(id)) return {};
  const file = join(keptBeside(id) ?? join(modulesFolder(), id), "not-names.json");
  return existsSync(file) ? ((JSON.parse(readFileSync(file, "utf8")) as { columns?: Record<string, unknown> }).columns ?? {}) : {};
}

/** Where a text holds a value its module says that column writes (ownValuesOf): its first character and just past its last. */
type OwnValue = readonly [start: number, end: number];

/** Every text value of every table of the database `bytes`, a line each, with where it is, and which are the `own` values of their columns. */
async function databaseText(bytes: Uint8Array, own: Readonly<Record<string, unknown>>): Promise<Array<{ where: string; text: string; ownValues: OwnValue[] }>> {
  const scratch = await mkdtemp(join(tmpdir(), "life-archive-check-"));
  const file = join(scratch, "copy.sqlite");
  await writeFile(file, bytes);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
    const found: Array<{ where: string; text: string; ownValues: OwnValue[] }> = [];
    for (const { name } of tables) {
      const quoted = `"${name.replaceAll('"', '""')}"`;
      const columns = (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(name) as Array<{ name: string }>).map((c) => c.name);
      if (columns.length === 0) continue;
      const rows = db.prepare(`SELECT ${columns.map((c) => `"${c.replaceAll('"', '""')}"`).join(", ")} FROM ${quoted}`).all() as Array<Record<string, unknown>>;
      const lines: string[] = [];
      const ownValues: OwnValue[] = [];
      let start = 0;
      for (const [column, value] of rows.flatMap((row) => Object.entries(row))) {
        if (typeof value !== "string") continue;
        const values = own[`${name}.${column}`];
        if (Array.isArray(values) && values.includes(value)) ownValues.push([start, start + value.length]);
        lines.push(value);
        start += value.length + 1;
      }
      if (lines.length > 0) found.push({ where: `table ${name}`, text: lines.join("\n"), ownValues });
    }
    return found;
  } finally {
    db.close();
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Every file in `dir` whose size is one of `sizes`, by size (the archive's folder, for the byte-for-byte check), but those `skipped`. */
async function bySize(dir: string, sizes: ReadonlySet<number>, skipped: (path: string) => boolean): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (skipped(path)) continue;
    const size = await stat(path).then((s) => s.size, () => -1);
    if (sizes.has(size)) found.push(path);
  }
  return found;
}

/**
 * The files of the builds for this Mac alone in `builds` (realData.ts) that hold real data, as their marks say: in a
 * build with modules' real data, what it reaches (realData.ts's reachOf, of `modules`' declarations: its databases,
 * and its answers to those questions, of a listed kind only those its listing answer names; every file of the build
 * when its questions do not read, or a module it names declares no real data here), but those the same bytes as a file
 * of the same build they do not reach (its made-up data's, as an answer every activity's playback gives alike). A build
 * with its owner's settings alone (its mark's `workspace`, no module's real data) is passed over, though it holds them:
 * his rail's order in the console's compiled code (vite.ts's LIFE_ARCHIVE_WORKSPACE), and each module's own settings
 * its `demo.workspace` took (friend map's look, in its page's head and in the answer of its view-settings route). Which
 * of its files hold them is not known here: nothing declares what a workspace reaches, as `demo.real.reaches` does for
 * real data, and every other file of such a build is the same bytes as an honest made-up build's (its shared code,
 * _headers, its made-up answers), so comparing it whole would refuse every build beside it. So a demo that copied his
 * settings from such a build is not caught here. `modules` is asked only where a build with real data is there.
 */
async function realFilesOf(builds: string, modules: () => Promise<readonly DemoModule[]>): Promise<(path: string) => boolean> {
  const real = new Set<string>();
  const whole: string[] = [];
  const entries = existsSync(builds) ? readdirSync(builds, { withFileTypes: true }) : [];
  for (const entry of entries) {
    const build = join(builds, entry.name);
    const mark = entry.isDirectory() ? realDataOf(build) : null;
    if (!mark) continue;
    // A mark that does not read may hold any module's real data that one may hold.
    const ids = mark.unreadable ? realIds(await modules()) : Object.keys(realOfMark(mark));
    // His settings alone: what of it holds them is not known (above), so none of it is compared.
    if (ids.length === 0) continue;
    const reach = reachOf(ids, await modules());
    if (reach === null) {
      whole.push(`${build}${sep}`);
      continue;
    }
    const data = join(build, DEMO_DATA);
    const reached = new Set(reach.databases.map((name) => join(data, databaseFile(name))));
    let keys: string[];
    try {
      keys = JSON.parse(readFileSync(join(data, "answers.json"), "utf8")) as string[];
    } catch {
      whole.push(`${build}${sep}`);
      continue;
    }
    const listed = listedPaths(reach, (question) => {
      try {
        return JSON.parse(readFileSync(join(data, answerFile(`GET ${pathOf(question)}`)), "utf8"));
      } catch {
        // No answer that reads: every one it would list is taken as reached.
        return null;
      }
    });
    for (const key of keys) {
      const path = key.slice(key.indexOf(" ") + 1).split("?")[0]!;
      if (reachedBy(reach, path, listed)) reached.add(join(data, answerFile(key)));
    }
    // The build's answers and databases its real data does not reach are the made-up data's, as in any build.
    const held = readdirSync(data, { recursive: true, withFileTypes: true }).filter((file) => file.isFile()).map((file) => join(file.parentPath, file.name));
    const isData = (file: string) => file !== join(data, "answers.json") && ["answer", "database"].includes(kindOf(relative(build, file)) ?? "");
    const madeUp = new Set(held.filter((file) => !reached.has(file) && isData(file)).map(shaOf));
    for (const file of held) if (reached.has(file) && !madeUp.has(shaOf(file))) real.add(file);
  }
  return (path) => real.has(path) || whole.some((folder) => path.startsWith(folder));
}

/** The module pages of the build whose files are `files` (each a folder one step under the site's pages/ with an index.html: pages/<id>/), by path. */
export const modulePagesOf = (files: readonly string[]): string[] =>
  files.flatMap((path) => (/^pages\/[a-z0-9-]+\/index\.html$/.test(path) ? [`/${path.slice(0, -"/index.html".length)}`] : []));

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const shaOf = (path: string) => sha(new Uint8Array(readFileSync(path)));

/**
 * What is wrong with the demo built at `out` (see the top), a line each; none when it is fit to publish. `modules` are
 * the modules' declarations, asked only for a build with real data beside it in the archive's folder (snapshot.ts's
 * demoModules unless given).
 */
export async function checkDemo(
  out: string,
  { scanner, archives, unnamed }: ArchivePrivacy,
  modules: () => Promise<readonly DemoModule[]> = async () => (await import("./snapshot.ts")).demoModules(),
  pictures: DemoPicture[] = [],
): Promise<string[]> {
  const problems: string[] = unnamed ? [UNNAMED_REFUSAL] : [];
  const real = realDataOf(out);
  if (real) problems.push(`${REAL_DATA_MARK}: built with real data (${realDataWhat(real)}): never publishable`);
  const files = (await filesUnder(out)).filter((path) => path !== REAL_DATA_MARK);
  // The routes its pages ask, of whose answers the files the server answered are kept at their own paths.
  const apis = demoApiPaths(modulePagesOf(files));
  if (files.length > MOST_FILES) problems.push(`${files.length} files: Cloudflare Pages takes at most ${MOST_FILES}`);
  const hashes = new Map<string, string>();
  const sizes = new Set<number>();
  for (const path of files) {
    const kind = kindOf(path, apis);
    if (kind === null) {
      problems.push(`${path}: not a file a demo is made of`);
      continue;
    }
    const bytes = new Uint8Array(await readFile(join(out, path)));
    if (bytes.length > MOST_BYTES) problems.push(`${path}: ${bytes.length} bytes, over Cloudflare Pages' 25 MiB a file`);
    hashes.set(sha(bytes), path);
    sizes.add(bytes.length);
    const picture = pictureOf(Buffer.from(bytes));
    if (kind === "database") {
      for (const { where, text, ownValues } of await databaseText(gunzipSync(bytes), ownValuesOf(path))) {
        for (const finding of scanner.scan(text)) {
          if (finding.rule === RULES.machine && ownValues.some(([start, end]) => start <= finding.start && finding.end <= end)) continue;
          const { line, column } = lineAndColumn(text, finding.start);
          problems.push(`${path} (${where}):${line}:${column}: ${finding.rule}`);
        }
      }
    } else if (picture !== null) {
      // A picture carrying anything beside its pixels is a problem; a plain one is for a person to look at.
      const rule = pictureRule(picture);
      if (rule !== null) problems.push(`${path}: ${rule}`);
      else pictures.push({ name: path });
    } else if (/\.(?:png|jpg|webp)$/.test(path)) {
      problems.push(`${path}: ${FILE_RULES.unreadable}`);
    } else if (!/\.(?:wasm|woff2?|ttf)$/.test(path)) {
      const { findings, pictures: embedded } = scanText(textOf(bytes), scanner, path);
      for (const { file, line, column, rule } of findings) {
        if (isCompiled(path) && DIGIT_SHAPES.has(rule)) continue;
        problems.push(`${file}:${line}:${column}: ${rule}`);
      }
      embedded.forEach((each) => pictures.push({ name: each.name, decoded: each }));
    }
  }
  for (const archive of archives) {
    const demo = `${resolve(out)}${sep}`;
    const realBuilds = resolve(archive, REAL_BUILDS_FOLDER);
    for (const { path, pid, running } of realScratches(realBuilds)) {
      problems.push(running ? `${stillBuildingLine({ path, pid })}: check again once it is done` : `${path}: the working folder of a build with real data, left by one that did not finish: remove it, or build with real data again, which removes it`);
    }
    const real = await realFilesOf(realBuilds, modules);
    const skipped = (path: string) => path.startsWith(demo) || (path.startsWith(`${realBuilds}${sep}`) && !real(path));
    for (const file of await bySize(resolve(archive), sizes, skipped)) {
      // The archive's folder is in use while it is compared (the export browser's profile most of all), so a file listed
      // may be gone by now: it holds no bytes to compare, and must not refuse the build.
      const bytes = await readFile(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (bytes === null) continue;
      const same = hashes.get(sha(new Uint8Array(bytes)));
      if (same) problems.push(`${same}: the same bytes as a file in the archive's folder`);
    }
    // An export that left for the NAS is no longer in the folder to compare, but its kept list has each file's hash.
    for (const { folder, files: left } of await readLeftExports(resolve(archive))) {
      for (const file of left) {
        const same = sizes.has(file.size) ? hashes.get(file.sha256) : undefined;
        if (same) problems.push(`${same}: the same bytes as a file of ${folder}, which left the archive's folder for the NAS`);
      }
    }
  }
  return problems;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  const out = resolve(values.out ?? join(import.meta.dirname, "..", "..", "dist-demo"));
  if (!existsSync(out)) {
    console.error(`No demo in ${out}: npm run build:demo builds one.`);
    process.exit(2);
  }
  const privacy = privacyOfArchives(archivesOf());
  if (privacy.note && !privacy.unnamed) console.error(uncheckedLine(privacy.note));
  if (privacy.madeUp) console.error(madeUpLine(privacy.madeUp));
  const pictures: DemoPicture[] = [];
  const problems = await checkDemo(out, privacy, undefined, pictures);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`The demo in ${out} holds only a demo's files, and nothing the privacy scan stops.`);
  if (pictures.length > 0) console.log(picturesLine(pictures));
}
