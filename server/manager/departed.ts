// A module that left this repository: one a commit of the checkout's own history took out, so the checkout no longer
// has its code. A settings section it left behind stops the settings from loading, and the refusal says it left
// (settings.ts). What it kept in an archive stays there.
//
// Two signs, either enough: the list of first-party modules (.gitignore, and first-party.json before it) named the id
// and a later commit took it out; or the checkout tracked files under modules/<id>/ and a commit deleted them. The
// newer of the two commits is the one said. A checkout that is no git repository, or a shallow clone that lacks the
// commit, shows neither.
//
// Read with a hardened git (git.ts), which imports nothing but Node's own. Plain synchronous code.

import { FIRST_PARTY_FILE, FIRST_PARTY_LINE } from "../modules/installed.ts";
import { runGit } from "./git.ts";

/** The commit that took a module out of this repository: its id, the day it was committed, and its subject. */
export interface Departure {
  readonly commit: string;
  readonly day: string;
  readonly subject: string;
}

const SEPARATOR = "\u0001";
const FIELD = "\u0002";
const FORMAT = `${SEPARATOR}%H${FIELD}%ct${FIELD}%cs${FIELD}%s`;

/** The commits `args` lists, newest first, each with what git printed after its line (a patch, with -p). */
function commits(root: string, args: readonly string[]): Array<Departure & { readonly at: number; readonly body: string }> | null {
  const run = runGit(["log", "--no-color", `--format=${FORMAT}`, ...args], { cwd: root });
  if (run.status !== 0) return null;
  return run.stdout.split(SEPARATOR).slice(1).map((block) => {
    const [head = "", ...rest] = block.split("\n");
    const [commit = "", at = "0", day = "", subject = ""] = head.split(FIELD);
    return { commit, at: Number(at), day, subject, body: rest.join("\n") };
  });
}

// A list once kept in this file, which older history holds: a JSON list, one id to a line.
const FORMER_FILE = "first-party.json";
const FORMER_LINE = /^\s*"([^"]+)",?\s*$/;

/** The ids a commit's patch of the list took out of it: a line it removes and adds only moved, or changed its comma. */
function takenOut(patch: string): readonly string[] {
  const lines = patch.split("\n").flatMap((text) => {
    const sign = text[0];
    if (sign !== "-" && sign !== "+") return [];
    const line = text.slice(1);
    const id = (FIRST_PARTY_LINE.exec(line) ?? FORMER_LINE.exec(line))?.[1];
    return id === undefined ? [] : [{ sign, id }];
  });
  return lines.filter((line) => line.sign === "-" && !lines.some((other) => other.id === line.id && other.sign === "+")).map((line) => line.id);
}

/**
 * The newest commit of `root`'s history (from HEAD) that took the module `id` out: out of the first-party list, or
 * its tracked files under modules/<id>/ deleted. Null when the history shows neither, or `root` is no git repository.
 */
export function departure(id: string, root: string): Departure | null {
  const listed = (commits(root, ["-p", "-U0", "--", FIRST_PARTY_FILE, FORMER_FILE]) ?? [])
    .find((commit) => takenOut(commit.body).includes(id));
  const deleted = (commits(root, ["--diff-filter=D", "-1", "--", `modules/${id}/`]) ?? [])[0];
  const found = [listed, deleted].filter((one) => one !== undefined);
  if (found.length === 0) return null;
  // The two lists' own order says which is newer only within each; the commit dates say it across them.
  const newest = found.sort((a, b) => b.at - a.at)[0]!;
  return { commit: newest.commit, day: newest.day, subject: newest.subject };
}

/** A departure in words: "mail left this repository with commit f80dfb4f on 2026-12-12 (feat(mail)!: …)". */
export const departureWords = (id: string, { commit, day, subject }: Departure): string => `${id} left this repository with commit ${commit.slice(0, 8)} on ${day} (${subject})`;
