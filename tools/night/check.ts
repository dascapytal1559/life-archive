// The night command's privacy check (night.ts): every file of a commit's tree, read from git and not from the folder, so
// what is checked is byte for byte what the public commit would hold (publicCommit.ts), whatever git has been told not
// to notice in the checkout. Each is held to the one check of whole files (server/privacyScan/files.ts), scanned with the
// names of the archives this checkout names (server/privacyScan/names.ts).
//
// A picture's pixels cannot be read, so a person looks at each: pictures.json names, by the SHA-256 of its bytes, every
// picture someone has opened, with where it was and what it shows. One not on it is a finding, and a picture that
// changes is a new one. Plain synchronous code (docs/effect.md).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { type FileFinding, linkTarget, masked, type Scanner, scanFile } from "../../server/privacyScan/files.ts";

/** The kept list of pictures someone has looked at, from the repository's root. */
export const PICTURES_FILE = "tools/night/pictures.json";

/** The kept list: each picture's SHA-256, with where it was and what it shows. */
export type KeptPictures = Readonly<Record<string, string>>;

/** The kept list the tree of `commit` holds, in the repository at `root`; an error when it is not an object of words by SHA-256. */
export function readKeptPictures(root: string, commit: string): KeptPictures {
  const kept = JSON.parse(git(root, ["cat-file", "blob", `${commit}:${PICTURES_FILE}`]).toString("utf8")) as unknown;
  const sound = typeof kept === "object" && kept !== null && !Array.isArray(kept) && Object.entries(kept).every(([sha, shows]) => /^[0-9a-f]{64}$/.test(sha) && typeof shows === "string" && shows.trim() !== "");
  if (!sound) throw new Error(`${PICTURES_FILE} is not an object naming what each picture shows by the SHA-256 of its bytes`);
  return kept as KeptPictures;
}

/** The rule a plain picture no one has looked at breaks, with the line that settles it once someone has. */
export const pictureUnseen = (sha256: string): string => `a picture no one has said they looked at: open it, and if it shows nothing private, add ${sha256} to ${PICTURES_FILE} with where it is and what it shows`;

/** The rule of a repository kept inside this one (a submodule): its files are not in the tree, so none was read. */
export const SUBMODULE = "a repository kept inside this one (a submodule), whose files the check cannot read";

export interface TreeCheck {
  /** Every path the tree holds. */
  readonly paths: readonly string[];
  readonly findings: readonly FileFinding[];
}

interface Entry {
  readonly mode: string;
  readonly oid: string;
  readonly path: string;
}

const LINK = "120000";
const SUBMODULE_MODE = "160000";

/** git's own output, its replacement objects (git replace) left out: a push sends the files they stand in for. */
const git = (root: string, args: readonly string[], input?: string): Buffer => execFileSync("git", ["--no-replace-objects", "-C", root, ...args], { input, maxBuffer: Number.POSITIVE_INFINITY, stdio: ["pipe", "pipe", "pipe"] });

/** Every entry of the tree of `commit`, in git's order. */
const entriesOf = (root: string, commit: string): Entry[] =>
  git(root, ["ls-tree", "-r", "-z", "--full-tree", commit])
    .toString("utf8")
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => {
      const [, mode, oid, path] = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]+)$/.exec(entry)!;
      return { mode: mode!, oid: oid!, path: path! };
    });

/** The bytes of each of `oids`, in order, by one `git cat-file --batch`: a line naming each and its size, then its bytes and a line's end. */
function blobsOf(root: string, oids: readonly string[]): Buffer[] {
  if (oids.length === 0) return [];
  const all = git(root, ["cat-file", "--batch"], `${oids.join("\n")}\n`);
  let at = 0;
  return oids.map((oid) => {
    const end = all.indexOf(0x0a, at);
    const [named, type, size] = all.toString("latin1", at, end).split(" ");
    if (named !== oid || type !== "blob") throw new Error(`git did not give the file ${oid}, so the tree was not read whole`);
    const bytes = all.subarray(end + 1, end + 1 + Number(size));
    at = end + 1 + Number(size) + 1;
    return bytes;
  });
}

/** The privacy check of every file of the tree of `commit`, in the repository at `root`: its findings, in the tree's order and then by place. */
export function checkTree(root: string, commit: string, scanner: Scanner, kept: KeptPictures): TreeCheck {
  const entries = entriesOf(root, commit);
  const files = entries.filter((entry) => entry.mode !== SUBMODULE_MODE);
  const blobs = new Map(blobsOf(root, files.map((entry) => entry.oid)).map((bytes, at) => [files[at]!.path, bytes]));
  // What a link may lead to: a file of the tree, or a folder of one.
  const held = new Set(entries.flatMap(({ path }) => path.split("/").map((_, at, parts) => parts.slice(0, at + 1).join("/"))));
  const findings = entries.flatMap(({ mode, path }): FileFinding[] => {
    const bytes = blobs.get(path);
    if (bytes === undefined) return [{ file: masked(path, scanner), line: 0, column: 0, rule: SUBMODULE }];
    if (mode === LINK) {
      const link = bytes.toString("utf8");
      const target = linkTarget(path, link)?.replace(/\/$/, "");
      return [...scanFile({ file: path, link }, scanner, { leadsOut: target === undefined || !held.has(target) }).findings];
    }
    const scan = scanFile({ file: path, bytes }, scanner);
    const unseen = scan.pictures.flatMap((picture): FileFinding[] => {
      const sha256 = createHash("sha256").update(picture.bytes).digest("hex");
      return Object.hasOwn(kept, sha256) ? [] : [{ file: picture.name, line: 0, column: 0, rule: pictureUnseen(sha256) }];
    });
    return [...scan.findings, ...unseen];
  });
  return { paths: entries.map((entry) => entry.path), findings };
}

/** A finding as the command prints it: `<file>:<line>:<column>: <rule>`, or `<file>: <rule>` for a whole file; never the text found. */
export const findingLine = ({ file, line, column, rule }: FileFinding): string => `${line === 0 ? file : `${file}:${line}:${column}`}: ${rule}`;
