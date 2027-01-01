// The files Infinitary stages for its agents' sessions, kept once each (docs/data.md's "Every LLM transcript"). For every
// session it writes the same instructions, skills and plugin out again, to crewmates/<task>/sessions/staged/<session>/,
// and deletes them later: by January 2027 that was 236,510 files from 3,749 sessions, with 262 different contents.
//
// So a staged folder is taken whole, as one set of (path, size, SHA-256):
//
//   transcripts/staged/<sha256>.zst   each different content once, whatever folder or source it came from
//   index.sqlite's staged_ tables     the sets, and each folder's references to the sets it held (stagedIndex.ts)
//
// A folder whose files have the sizes and times recorded is not read again; one staged again with the same contents adds
// nothing; one whose set changed has a reference beside the earlier one. Of the files' own modification times only the
// earliest is kept. The contents are in no source's list of files, so nothing lets them leave this Mac.
//
// foldStaged brings in the copies that earlier passes kept as files of their own, and unfoldStaged is the way back to
// them. Each finishes what one cut short left. In a fold, what takes a copy's place is on the disk and read back before
// the copy goes, and the copy goes before its entry; on the way back, the copies are written before their entries take
// the references' place, and the contents go last.

import { createHash } from "node:crypto";
import { constants as fsConstants, existsSync } from "node:fs";
import { copyFile, mkdir, open, readdir, readFile, rename, rm, rmdir, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { constants, zstdCompressSync } from "node:zlib";
import { versionFile } from "./databaseVersions.ts";
import { transcriptsFolder } from "./folders.ts";
import { type StagedFile, type StagedReference, setOf, stampOf } from "./stagedIndex.ts";
import { storedBytes } from "./storedBytes.ts";
import type { StoredFile, TranscriptIndex } from "./transcriptIndex.ts";

const STAGED = "staged";

/** Where a content is kept. */
export const stagedContentFile = (dataDir: string, sha256: string): string => join(transcriptsFolder(dataDir), STAGED, `${sha256}.zst`);

/** As the other transcripts are compressed (transcripts.ts). */
const LEVEL = 9;
/** Folders folded, or written back, in one step: each step ends with the disk flushed, which takes longer than the rest of it. */
const FOLDERS_A_STEP = 100;

const sha256Of = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** What a file gives back is `size` bytes of that SHA-256. */
function gives(file: string, { size, sha256 }: { size: number; sha256: string }): boolean {
  try {
    const bytes = storedBytes(file);
    return bytes.length === size && sha256Of(bytes) === sha256;
  } catch {
    return false;
  }
}

/** Keeps a content, in place of what is stored under its name, and records it once it is read back. */
async function keepContent(dataDir: string, index: TranscriptIndex, bytes: Buffer, sha256: string): Promise<void> {
  const file = stagedContentFile(dataDir, sha256);
  const partial = `${file}.partial`;
  await mkdir(dirname(file), { recursive: true });
  const handle = await open(partial, "w");
  try {
    await handle.writeFile(zstdCompressSync(bytes, { params: { [constants.ZSTD_c_compressionLevel]: LEVEL, [constants.ZSTD_c_checksumFlag]: 1 } }));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(partial, file);
  if (!gives(file, { size: bytes.length, sha256 })) throw new Error(`${file} does not give back what was written to it`);
  index.staged.saveContent(sha256, bytes.length, (await stat(file)).size);
}

/** Whether a content is kept as recorded, by its stored file's size. */
const isKept = async (dataDir: string, index: TranscriptIndex, sha256: string): Promise<boolean> => {
  const recorded = index.staged.content(sha256);
  return recorded !== undefined && (await stat(stagedContentFile(dataDir, sha256)).then(({ size }) => size === recorded.stored, () => false));
};

/** A file of a staged folder as the pass's walk found it: its path in the folder, and where it is. */
export interface StagedFound {
  path: string;
  at: string;
  size: number;
  mtimeMs: number;
}

export interface TakenFolder {
  outcome: "new" | "same";
  /** Bytes read, and the contents first met. */
  read: number;
  contents: number;
  /** What could not be read, each with why. */
  problems: string[];
}

/**
 * Takes what a staged folder holds. `whole` is whether the walk read all of it: of a folder known already, what is only
 * part of it says nothing new and waits for a pass that reads it all. `room` throws when the disk has none for a
 * content of so many bytes.
 */
export async function takeStaged(
  { dataDir, index, source, folder, found, whole, room }:
  { dataDir: string; index: TranscriptIndex; source: string; folder: string; found: readonly StagedFound[]; whole: boolean; room: (bytes: number) => Promise<void> },
): Promise<TakenFolder> {
  const last = index.staged.of(source, folder).at(-1);
  const there = () => last?.goneAt !== undefined && index.staged.saveGone(last, null);
  const taken: TakenFolder = { outcome: "same", read: 0, contents: 0, problems: [] };
  if (last?.stamp === stampOf(found)) {
    there();
    return taken;
  }
  const read: Array<StagedFound & StagedFile> = [];
  for (const file of found) {
    let bytes: Buffer;
    try {
      bytes = await readFile(file.at);
    } catch (error) {
      // Deleted since the walk, as the whole folder soon is.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") taken.problems.push(`${folder}/${file.path}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`);
      continue;
    }
    taken.read += bytes.length;
    const sha256 = sha256Of(bytes);
    if (!(await isKept(dataDir, index, sha256))) {
      await room(bytes.length);
      await keepContent(dataDir, index, bytes, sha256);
      taken.contents++;
    }
    read.push({ ...file, size: bytes.length, sha256 });
  }
  if (read.length === 0) return taken;
  if (last && (!whole || taken.problems.length > 0)) {
    there();
    return taken;
  }
  const set = setOf(read);
  // The times are the walk's, so a file written since is met again by the next pass.
  const reference: StagedReference = { source, folder, nth: (last?.nth ?? 0) + 1, set, firstWriteMs: Math.min(...read.map(({ mtimeMs }) => mtimeMs)), stamp: stampOf(read) };
  if (last?.set === set) index.staged.save({ ...reference, nth: last.nth, firstWriteMs: last.firstWriteMs }, read);
  else {
    index.staged.save(reference, read);
    taken.outcome = "new";
  }
  return taken;
}

/** A staged folder's files as an earlier pass kept them, each with a stored copy and an entry of its own. */
export interface CopiedFolder {
  folder: string;
  /** By path in the folder. */
  copies: Map<string, StoredFile>;
}

/** The staged folders of a source still kept as copies; not one of which a file has more than one version, or has left for the NAS, which a set cannot say. */
export function copiedFolders(index: TranscriptIndex, source: string, folderOf: (rel: string) => string | null): CopiedFolder[] {
  const folders = new Map<string, CopiedFolder>();
  const not = new Set<string>();
  for (const [rel, entry] of index.files(source)) {
    const folder = folderOf(rel);
    if (folder === null) continue;
    if (entry.versions > 1 || index.away(source, rel, 1)) not.add(folder);
    const one = folders.get(folder) ?? { folder, copies: new Map() };
    one.copies.set(rel.slice(folder.length + 1), entry);
    folders.set(folder, one);
  }
  return [...folders.values()].filter(({ folder }) => !not.has(folder));
}

/** What is there of a folder kept as copies, for a dry run to tell whether it changed. */
export const copiedStamp = ({ copies }: CopiedFolder): string => stampOf([...copies].map(([path, { size, mtimeMs }]) => ({ path, size, mtimeMs })));

/** Removes `folder` and the folders above it, up to `end`, as far as each is empty. */
async function removeEmpty(folder: string, end: string): Promise<void> {
  for (let at = folder; at.startsWith(`${end}/`); at = dirname(at)) {
    try {
      await rmdir(at);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return;
    }
  }
}

/** In steps of FOLDERS_A_STEP. */
function* steps<T>(all: readonly T[]): Generator<T[]> {
  for (let at = 0; at < all.length; at += FOLDERS_A_STEP) yield all.slice(at, at + FOLDERS_A_STEP);
}

export interface Folded {
  folders: number;
  files: number;
  problems: string[];
}

/**
 * Brings the folders an earlier pass kept as copies into the sets, one step at a time (each to be run to its end): a
 * copy and its entry go only once the folder's reference, read back from the index, names its path, size and SHA-256,
 * and the content stored for it gives those bytes back.
 */
export function* foldStaged(
  { dataDir, index, source, folders, room }:
  { dataDir: string; index: TranscriptIndex; source: string; folders: readonly CopiedFolder[]; room: (bytes: number) => Promise<void> },
): Generator<() => Promise<Folded>> {
  const store = join(transcriptsFolder(dataDir), source);
  const copyOf = (folder: string, path: string) => versionFile(join(store, folder, path), 1);
  /** Every copy of each content, so one that is damaged does not keep the rest from folding. */
  const copies = new Map<string, string[]>();
  for (const { folder, copies: kept } of folders) for (const [path, { sha256 }] of kept) {
    const all = copies.get(sha256);
    if (all) all.push(copyOf(folder, path));
    else copies.set(sha256, [copyOf(folder, path)]);
  }
  /** The contents read back whole in this fold, and those no copy gives. */
  const whole = new Map<string, boolean>();
  const ensure = async (content: { size: number; sha256: string }): Promise<boolean> => {
    const known = whole.get(content.sha256);
    if (known !== undefined) return known;
    let good = (await isKept(dataDir, index, content.sha256)) && gives(stagedContentFile(dataDir, content.sha256), content);
    if (!good) {
      const copy = copies.get(content.sha256)!.find((file) => gives(file, content));
      if (copy !== undefined) {
        await room(content.size);
        await keepContent(dataDir, index, storedBytes(copy), content.sha256);
        good = true;
      }
    }
    whole.set(content.sha256, good);
    return good;
  };
  for (const step of steps(folders)) {
    yield async () => {
      const folded: Folded = { folders: 0, files: 0, problems: [] };
      const ready: Array<{ folder: string; files: StagedFile[]; reference: StagedReference }> = [];
      for (const one of step) {
        const files = [...one.copies].map(([path, { size, sha256 }]) => ({ path, size, sha256 }));
        const lost: string[] = [];
        for (const file of files) if (!(await ensure(file))) lost.push(file.path);
        if (lost.length > 0) {
          folded.problems.push(`${one.folder} stays as copies: no stored copy gives back ${lost[0]}${lost.length > 1 ? ` and ${lost.length - 1} more` : ""}`);
          continue;
        }
        const entries = [...one.copies.values()];
        const set = setOf(files);
        const references = index.staged.of(source, one.folder);
        const goneAt = entries.every((entry) => entry.goneAt !== undefined) ? entries.map((entry) => entry.goneAt!).sort().at(-1) : undefined;
        const reference = references.find((kept) => kept.set === set) ?? { source, folder: one.folder, nth: references.length > 0 ? references[0]!.nth - 1 : 1, set, firstWriteMs: Math.min(...entries.map(({ mtimeMs }) => mtimeMs)), stamp: copiedStamp(one), goneAt };
        ready.push({ folder: one.folder, files, reference });
      }
      index.together(() => {
        for (const { reference, files } of ready) index.staged.save(reference, files);
      });
      const gone: string[] = [];
      for (const { folder, files, reference } of ready) {
        const back = index.staged.of(source, folder).some(({ nth, set }) => nth === reference.nth && set === reference.set) ? new Map(index.staged.files(reference.set).map((file) => [file.path, file])) : new Map<string, StagedFile>();
        if (back.size !== files.length || !files.every(({ path, size, sha256 }) => back.get(path)?.size === size && back.get(path)?.sha256 === sha256)) {
          folded.problems.push(`${folder} stays as copies: its reference does not give back the same files`);
          continue;
        }
        for (const { path } of files) await rm(copyOf(folder, path), { force: true });
        for (const held of new Set(files.map(({ path }) => dirname(copyOf(folder, path))))) await removeEmpty(held, store);
        gone.push(...files.map(({ path }) => `${folder}/${path}`));
        folded.folders++;
        folded.files += files.length;
      }
      index.remove(source, gone);
      return folded;
    };
  }
}

/**
 * The way back to a copy of each staged file under its session's path, as the code from before the sets kept them: every
 * reference written out as files with entries, a later set's different content a version beside the earlier, and then the
 * contents and their tables removed. Each file has its folder's first write time. The caller holds the transcripts' lock.
 */
export async function unfoldStaged(dataDir: string, index: TranscriptIndex, now = Date.now()): Promise<{ folders: number; files: number }> {
  const folders = new Map<string, StagedReference[]>();
  for (const reference of index.staged.references()) {
    const key = `${reference.source}\0${reference.folder}`;
    folders.set(key, [...(folders.get(key) ?? []), reference]);
  }
  const roots = new Map(index.sources().map(({ name, root }) => [name, root]));
  const undone = { folders: 0, files: 0 };
  for (const step of steps([...folders.values()])) {
    const entries: Array<{ source: string; rel: string; entry: StoredFile }> = [];
    for (const references of step) {
      const { source, folder, goneAt } = references.at(-1)!;
      const made = new Map<string, StoredFile>();
      const last = new Set(index.staged.files(references.at(-1)!.set).map(({ path }) => path));
      for (const { set, firstWriteMs } of references) {
        for (const { path, size, sha256 } of index.staged.files(set)) {
          const rel = `${folder}/${path}`;
          const before = made.get(path) ?? index.file(source, rel);
          if (before?.sha256 === sha256) {
            made.set(path, before);
            continue;
          }
          const content = stagedContentFile(dataDir, sha256);
          const copy = versionFile(join(transcriptsFolder(dataDir), source, rel), (before?.versions ?? 0) + 1);
          await mkdir(dirname(copy), { recursive: true });
          await copyFile(content, copy, fsConstants.COPYFILE_FICLONE);
          if (!gives(copy, { size, sha256 })) throw new Error(`${content} does not give back the ${size} bytes recorded, so ${copy} could not be written; what was written out before it is kept, and the contents are as they were`);
          made.set(path, { size, mtimeMs: firstWriteMs, sha256, versions: (before?.versions ?? 0) + 1, stored: (await stat(copy)).size, earlier: before ? before.earlier + before.stored : 0 });
          undone.files++;
        }
      }
      for (const [path, { goneAt: _, ...entry }] of made) {
        const gone = last.has(path) ? goneAt : (goneAt ?? new Date(now).toISOString());
        entries.push({ source, rel: `${folder}/${path}`, entry: { ...entry, ...(gone === undefined ? {} : { goneAt: gone }) } });
      }
      undone.folders++;
    }
    index.together(() => {
      for (const { source, rel, entry } of entries) index.save({ name: source, root: roots.get(source)! }, [[rel, entry]]);
      for (const [{ source, folder }] of step) index.staged.remove(source, folder);
    });
  }
  index.unstaged();
  await rm(join(transcriptsFolder(dataDir), STAGED), { recursive: true, force: true });
  return undone;
}

/** The references to what a session was staged: `session` is its id, or the end of its folder's path with the source before it. */
export function stagedOf(index: TranscriptIndex, session: string): StagedReference[] {
  const found = index.staged.references().filter(({ source, folder }) => `/${source}/${folder}`.endsWith(`/${session}`));
  if (found.length === 0) throw new Error(`nothing staged is kept for a session ${session}`);
  const folders = [...new Set(found.map(({ source, folder }) => `${source}/${folder}`))];
  if (folders.length > 1) throw new Error(`${session} names ${folders.length} staged folders: say which, such as ${folders[0]}`);
  return found;
}

/** Writes the files a reference names into `to`, a folder that is empty or not there yet, each with the folder's first write time. */
export async function writeStaged(dataDir: string, index: TranscriptIndex, { set, firstWriteMs }: StagedReference, to: string): Promise<{ files: number; size: number }> {
  if (existsSync(to) && (await readdir(to)).length > 0) throw new Error(`${to} is not empty`);
  const written = { files: 0, size: 0 };
  const at = new Date(firstWriteMs);
  for (const { path, size, sha256 } of index.staged.files(set)) {
    const bytes = storedBytes(stagedContentFile(dataDir, sha256));
    if (bytes.length !== size || sha256Of(bytes) !== sha256) throw new Error(`${stagedContentFile(dataDir, sha256)} does not give back what is recorded of ${path}`);
    const file = join(to, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: "wx" });
    await utimes(file, at, at);
    written.files++;
    written.size += size;
  }
  return written;
}

export interface StagedCheck {
  /** Contents that give back their size and SHA-256. */
  contents: number;
  /** References of whose sets every file's content does. */
  references: number;
  /** Of them, those whose folder is still as it was taken, byte for byte. */
  matchOriginal: number;
  bad: string[];
}

/** Reads back every content kept and follows every reference to them, each against its folder when the tool still has it as it was (`roots`: where each source's tool keeps its files). */
export async function checkStaged(dataDir: string, index: TranscriptIndex, roots: ReadonlyMap<string, string>): Promise<StagedCheck> {
  const result: StagedCheck = { contents: 0, references: 0, matchOriginal: 0, bad: [] };
  const good = new Set<string>();
  for (const content of index.staged.contents()) {
    if (gives(stagedContentFile(dataDir, content.sha256), content)) good.add(content.sha256);
    else result.bad.push(`${STAGED}/${content.sha256}.zst: does not give back the ${content.size} bytes recorded`);
  }
  result.contents = good.size;
  const sets = new Map<string, { files: StagedFile[]; wrong: string | null }>();
  const setNamed = (set: string) => {
    const known = sets.get(set);
    if (known) return known;
    const files = index.staged.files(set);
    const lost = files.filter(({ sha256 }) => !good.has(sha256));
    const read = { files, wrong: setOf(files) !== set ? "its set is not the one recorded" : lost.length > 0 ? `${lost.length} of its ${files.length} files cannot be given back, ${lost[0]!.path} among them` : null };
    sets.set(set, read);
    return read;
  };
  const references = index.staged.references();
  for (const [i, { source, folder, nth, set, stamp, goneAt }] of references.entries()) {
    const { files, wrong } = setNamed(set);
    const name = `${source}/${folder}${nth === 1 ? "" : ` (reference ${nth})`}`;
    if (wrong) {
      result.bad.push(`${name}: ${wrong}`);
      continue;
    }
    result.references++;
    const root = roots.get(source);
    const next = references[i + 1];
    if (root === undefined || goneAt !== undefined || (next?.source === source && next.folder === folder)) continue;
    const at = (path: string) => join(root, folder, path);
    const now = await Promise.all(files.map(({ path }) => stat(at(path)).then(({ size, mtimeMs }) => ({ path, size, mtimeMs }), () => null)));
    if (now.includes(null) || stampOf(now as Array<{ path: string; size: number; mtimeMs: number }>) !== stamp) continue;
    let same = true;
    for (const { path, sha256 } of files) same &&= sha256Of(await readFile(at(path))) === sha256;
    if (same) result.matchOriginal++;
    else result.bad.push(`${name}: not the bytes of its tool's files, though their sizes and times are`);
  }
  return result;
}
