// Where the warehouse finds every LLM session on this Mac: each tool's own folders (WAREHOUSE_SOURCES), and, for a
// session its tool has since deleted (Claude Code deletes a session 30 days after it last changed), the copy the
// archive keeps of every transcript (../transcripts.ts: transcripts/<source>/<its path>.zst, its index
// saying when the tool's file went). A session is found once: a tool's file when it is there, else the archive's copy.
// The index still names a copy that has left for the NAS (../transcriptVersions.ts), so its session is still found, at
// the same size and time: what reads the copy asks for it back first (../awayFiles.ts).
// The sessions taken from another computer (../otherComputers.ts) are the archive's copies alone. A session this
// computer keeps a copy of too (the Claude desktop app copies those it runs over SSH) is marked as the other's, where it
// ran: wholeSession.ts prefers the other computer's copy regardless of which file changed.
// The archive can move to another computer. A file's place (WarehouseSource.place) is its path without the part that
// changes with the computer, by which the import knows it again under the new home (movedBookmarks.ts); and the
// accounts whose folders are not there are the archive's copies alone (absentAccountsSources).
// Codex's rollout rewritten as .jsonl.zst is the same session as the .jsonl it was: the .jsonl's copy is passed over
// while the .zst is there. A conversation of a closed task that Infinitary compressed (../compressedConversations.ts) goes
// by its plain path, size and date, so it is the session already read from the plain file.
//
// Infinitary's sessions (../infinitary.ts) are read where their client wrote them: a Claude-served one in the Claude
// account's own folder, as a Claude Code profile's are, and every other (Pi's, and the Antigravity program's, which the
// app records in Pi's dialect) from the app's own record in its data folder. The app's copy of a Claude session beside
// those records (told by its sidecar) is the client's file byte for byte. It is passed over where the client's own file
// is found, so the session is read once, and read as a Claude transcript where it is not: a session that ran on another
// of the owner's computers has only this copy here.

import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, posix, relative, sep } from "node:path";
import { pathSetting } from "life-archive/sdk/server.ts";
import { conversationName, plainSizeOf, sameDate } from "../compressedConversations.ts";
import { transcriptsFolder } from "../folders.ts";
import { holdsInfinitaryRecords, INFINITARY_CLAUDE_PREFIX, infinitaryData, isInfinitaryRecord, sidecarOf } from "../infinitary.ts";
import { otherComputers } from "../otherComputers.ts";
import { type StoredFile, withTranscriptIndex } from "../transcriptIndex.ts";
import { versionFile } from "../transcripts.ts";
import { GROK_FILES } from "./grok.ts";

/** The transcripts source that keeps Infinitary's Claude accounts' folders (../transcripts.ts). */
const INFINITARY_CLAUDE_SOURCE = "claude-infinitary";

/** The one that keeps Claude Code's profiles. */
const CLAUDE_PROFILES_SOURCE = "claude-profiles";

/** What a session's facts call an Infinitary Claude account's folder: infinitary-<account>. */
const infinitaryAccount = (folder: string): string => folder.slice(".claude-".length);

/** How a source's sessions are laid out, and so read. */
export type SourceKind = "claude" | "codex" | "grok" | "pi";

/** One tool's folder of sessions, and where its files are in the archive's copies (the transcripts source and the folder's path there). */
export interface WarehouseSource {
  kind: SourceKind;
  /** The home it is in, as a session's facts say it: claude, a Claude profile's name, infinitary-<account> (an Infinitary Claude account's), codex, grok, pi, infinitary. */
  account: string;
  root: string;
  /**
   * `root` below the folder that is another on another computer (the home, the profiles' folder; Infinitary's data
   * folder itself, so ""). None for another computer's sessions, which are named by where they were taken from.
   */
  place?: string;
  /** The transcripts source its files are kept in, and their folder there (the source's root when ""). */
  copies?: { source: string; prefix: string };
  /** Laid out as Infinitary's data folder: its sessions are its records (../infinitary.ts's isInfinitaryRecord), not where the kind's tool keeps them. */
  layout?: "infinitary";
  /** The other computer its sessions ran on (../otherComputers.ts), read from `copies` alone: `root` is where they were taken from. */
  computer?: string;
}

/** The origin the index keeps a source's sessions under. */
export const originOf = ({ kind }: WarehouseSource): string => ({ claude: "claude-code", codex: "codex", grok: "grok-cli", pi: "pi" })[kind];

/**
 * Every tool folder on this machine: each tool's own, each Claude
 * Code profile found in `profiles` (CLAUDE_PROFILES_DIR, .env.example: a folder of profiles, each <name>/projects; none
 * unless named), and Infinitary's: each of its Claude accounts' folders in `home`, and its data folder `infinitary`.
 */
export function warehouseSources(home = homedir(), profiles: string | null = pathSetting("CLAUDE_PROFILES_DIR") ?? null, infinitary = infinitaryData(home)): WarehouseSource[] {
  const under = (base: string, place: string) => ({ root: join(base, place), place });
  return [
    { kind: "claude", account: "claude", ...under(home, ".claude/projects"), copies: { source: "claude-code", prefix: "projects" } },
    ...claudeProfiles(profiles).map((name) => accountSource(CLAUDE_PROFILES_SOURCE, profiles!, name)),
    ...infinitaryClaudeFolders(home).map((name) => accountSource(INFINITARY_CLAUDE_SOURCE, home, name)),
    { kind: "pi", account: "infinitary", ...under(infinitary, ""), copies: { source: "infinitary", prefix: "" }, layout: "infinitary" },
    { kind: "codex", account: "codex", ...under(home, ".codex/sessions"), copies: { source: "codex", prefix: "sessions" } },
    { kind: "codex", account: "codex", ...under(home, ".codex/archived_sessions"), copies: { source: "codex", prefix: "archived_sessions" } },
    { kind: "grok", account: "grok", ...under(home, ".grok/sessions"), copies: { source: "grok", prefix: "sessions" } },
    { kind: "pi", account: "pi", ...under(home, ".pi/agent/sessions"), copies: { source: "pi", prefix: "sessions" } },
  ];
}

/** One Claude account's sessions: a profile's or an Infinitary account's folder `name` in `base`, kept in the transcripts source `source`. */
const accountSource = (source: string, base: string, name: string): WarehouseSource => ({
  kind: "claude", account: source === INFINITARY_CLAUDE_SOURCE ? infinitaryAccount(name) : name, root: join(base, name, "projects"), place: `${name}/projects`, copies: { source, prefix: `${name}/projects` },
});

/**
 * The Claude accounts whose sessions the archive in `dataDir` keeps and whose folders `here` (this computer's sources)
 * does not have, as after a move of the archive: read from the archive's copies, each named where it was taken. Without
 * them a session such an account shares with one that is here would have a file the import cannot find.
 */
export function absentAccountsSources(dataDir: string, here: readonly WarehouseSource[] = warehouseSources()): WarehouseSource[] {
  return [CLAUDE_PROFILES_SOURCE, INFINITARY_CLAUDE_SOURCE].flatMap((source) => {
    const present = new Set(here.flatMap(({ copies }) => (copies?.source === source ? [copies.prefix] : [])));
    const root = withTranscriptIndex(dataDir, (index) => index.sources().find(({ name }) => name === source)?.root);
    return root === undefined ? [] : keptHomes(dataDir, source).map((name) => accountSource(source, root, name)).filter(({ copies }) => !present.has(copies!.prefix));
  });
}

/** The other computers' folders of sessions the archive in `dataDir` keeps, each laid out as the same tool's here. */
export function otherComputersSources(dataDir: string): WarehouseSource[] {
  const here = warehouseSources();
  return otherComputers(dataDir).flatMap(({ tool, computer, source }) => {
    // Its accounts are not this computer's, so they are read off what is kept.
    const homes: Array<Pick<WarehouseSource, "kind" | "account" | "layout"> & { prefix: string }> = tool === CLAUDE_PROFILES_SOURCE || tool === INFINITARY_CLAUDE_SOURCE
      ? keptHomes(dataDir, source.name).map((name) => ({ kind: "claude", account: tool === INFINITARY_CLAUDE_SOURCE ? infinitaryAccount(name) : name, prefix: `${name}/projects` }))
      : here.flatMap(({ kind, account, copies, layout }) => (copies?.source === tool ? [{ kind, account, prefix: copies.prefix, layout }] : []));
    return homes.map(({ kind, account, prefix, layout }) => ({ kind, account, root: join(source.root, prefix), copies: { source: source.name, prefix }, computer, ...(layout ? { layout } : {}) }));
  });
}

/** The Claude Code homes (profiles, or Infinitary's accounts' folders) with sessions that the transcripts source `name` keeps, by name. */
function keptHomes(dataDir: string, name: string): string[] {
  const homes = new Set<string>();
  withTranscriptIndex(dataDir, (index) => {
    for (const [rel] of index.files(name)) {
      const [home, folder] = rel.split("/");
      if (folder === "projects") homes.add(home!);
    }
  });
  return [...homes].sort();
}

/** Every folder of sessions the warehouse reads: this machine's tools', then, from what the archive in `dataDir` keeps, the accounts' not on it and the other computers'. */
export const everySource = (dataDir: string): WarehouseSource[] => withTranscriptIndex(dataDir, () => [...warehouseSources(), ...absentAccountsSources(dataDir), ...otherComputersSources(dataDir)]);

/** The Claude Code profiles in `folder` (CLAUDE_PROFILES_DIR): each folder in it with a projects folder, by name; none when there is no folder. */
export function claudeProfiles(folder: string | null): string[] {
  return folder !== null && existsSync(folder) ? readdirSync(folder).filter((name) => existsSync(join(folder, name, "projects"))).sort() : [];
}

/** One session to read:its tool's path (its key in the bookmarks), and the archive's copy to read when the tool's file is gone. */
export interface SessionFile {
  source: WarehouseSource;
  /** Its path in the tool's folder: a file, or a Grok session's folder. */
  path: string;
  /** Its path below the source's root. */
  rel: string;
  /** The archive's copy (a .zst; of a Grok session's folder, its chat_history.jsonl's, the others beside it), when the tool no longer has it; it may be on the NAS alone. */
  stored?: string;
  /** Infinitary has compressed it: another file stands in the place of `path` (../compressedConversations.ts), and `size` is the plain one's. */
  compressed?: boolean;
  size: number;
  mtimeMs: number;
  subagent: boolean;
}

/** Whether a session file is as `mark` recorded it, by its size and date. */
export const asBookmarked = (file: SessionFile, mark: { size: number; mtimeMs: number }): boolean =>
  mark.size === file.size && (file.compressed ? sameDate(mark.mtimeMs, file.mtimeMs) : mark.mtimeMs === file.mtimeMs);

/** Infinitary's Claude accounts' folders in `home` (../infinitary.ts), each with a projects folder, by name. */
export function infinitaryClaudeFolders(home: string): string[] {
  return existsSync(home) ? readdirSync(home).filter((name) => name.startsWith(INFINITARY_CLAUDE_PREFIX) && existsSync(join(home, name, "projects"))).sort() : [];
}

/** Whether `source` is of Infinitary's copies of Claude sessions (sessionFiles makes it, of the app's data folder's). */
export const isClaudeCopies = ({ kind, layout }: WarehouseSource): boolean => kind === "claude" && layout === "infinitary";

/**
 * Every session file the warehouse reads of `sources`: each one's (sessionFiles), but Infinitary's copy of a Claude
 * session whose own file is among them, a tool's or the archive's copy of it. That takes every source together.
 */
export function warehouseFiles(sources: readonly WarehouseSource[], dataDir: string | null): SessionFile[] {
  return dataDir === null ? sessionsOf(sources, null) : withTranscriptIndex(dataDir, () => sessionsOf(sources, dataDir));
}

function sessionsOf(sources: readonly WarehouseSource[], dataDir: string | null): SessionFile[] {
  const files = sources.flatMap((source) => sessionFiles(source, dataDir));
  const originals = new Set(files.flatMap((f) => (f.source.kind === "claude" && !isClaudeCopies(f.source) && !f.subagent ? [basename(f.rel)] : [])));
  // The archive's copies of an account whose folder is not in this home are among no source's files: an archive moved to
  // another computer holds them, their sessions indexed where it was, and must not read each again from Infinitary's copy.
  if (dataDir !== null) withTranscriptIndex(dataDir, (index) => {
    for (const [rel] of index.files(INFINITARY_CLAUDE_SOURCE)) {
      const [, folder, , name, ...deeper] = rel.split("/");
      if (folder === "projects" && name !== undefined && deeper.length === 0) originals.add(name);
    }
  });
  return files.filter((f) => !isClaudeCopies(f.source) || !originals.has(basename(f.rel)));
}

/** Whether `rel` (below a source's root) is one of its sessions, and a subagent's. */
function sessionOf({ kind, layout }: WarehouseSource, rel: string): { subagent: boolean } | null {
  if (layout === "infinitary") return isInfinitaryRecord(rel) ? { subagent: false } : null;
  const parts = rel.split("/");
  if (kind === "claude") {
    if (parts.length === 2 && parts[1].endsWith(".jsonl")) return { subagent: false };
    if (parts.length === 4 && parts[2] === "subagents" && /^agent-.*\.jsonl$/.test(parts[3])) return { subagent: true };
    return null;
  }
  if (kind === "codex") return /^rollout-.*\.jsonl(\.zst)?$/.test(parts.at(-1)!) ? { subagent: false } : null;
  if (kind === "pi") return parts.length === 2 && parts[1].endsWith(".jsonl") ? { subagent: false } : null;
  // A Grok session is a folder (sessionFiles finds it by its chat_history.jsonl); no file is one (the CLI's
  // prompt_history.jsonl beside them is its own).
  return null;
}

/**
 * Every session file a source has, its tool's and the copies of those since gone (`dataDir`, the archive's folder, for
 * its copies), Infinitary's copies of Claude sessions as Claude's (isClaudeCopies); with `only`, those at a path below
 * the source's root it takes, and no folder it refuses is walked.
 */
export function sessionFiles(source: WarehouseSource, dataDir: string | null, only: (rel: string) => boolean = () => true): SessionFile[] {
  const found = new Map<string, SessionFile>();
  /** Infinitary's sidecars, each beside its copy of a Claude session. */
  const sidecars = new Set<string>();
  const walk = (rel: string, depth: number) => {
    const path = rel ? join(source.root, rel) : source.root;
    let names: string[];
    try {
      names = readdirSync(path);
    } catch {
      return;
    }
    for (const name of names.sort()) {
      const standing = rel ? `${rel}/${name}` : name;
      const childRel = source.layout === "infinitary" ? conversationName(standing) : standing;
      if (childRel === null || !only(childRel)) continue;
      const compressed = childRel === standing ? undefined : join(source.root, standing);
      if (compressed && existsSync(join(source.root, childRel))) continue;
      let info;
      try {
        info = statSync(compressed ?? join(source.root, childRel));
      } catch {
        continue;
      }
      if (source.kind === "grok" && depth === 1 && info.isDirectory()) {
        // Its bookmark is all its files' together, so an update to its summary or usage alone reads it again.
        const stats = GROK_FILES.flatMap((name) => {
          const file = join(source.root, childRel, name);
          return existsSync(file) ? [{ name, stat: statSync(file) }] : [];
        });
        if (stats.some((s) => s.name === "chat_history.jsonl")) {
          const size = stats.reduce((n, s) => n + s.stat.size, 0);
          const mtimeMs = Math.max(...stats.map((s) => s.stat.mtimeMs));
          found.set(childRel, { source, path: join(source.root, childRel), rel: childRel, size, mtimeMs, subagent: false });
        }
        continue;
      }
      if (info.isDirectory()) {
        if (depth < 4 && (source.layout !== "infinitary" || holdsInfinitaryRecords(childRel))) walk(childRel, depth + 1);
        continue;
      }
      if (source.layout === "infinitary" && childRel.endsWith(".served.jsonl")) sidecars.add(childRel);
      const session = sessionOf(source, childRel);
      if (!session) continue;
      const file = { source, path: join(source.root, childRel), rel: childRel, mtimeMs: info.mtimeMs, subagent: session.subagent };
      if (compressed === undefined) found.set(childRel, { ...file, size: info.size });
      else {
        try {
          found.set(childRel, { ...file, size: plainSizeOf(compressed), compressed: true });
        } catch {
          // Not what the app writes, which the transcripts' pass says; the archive's copy is read, if it has one.
        }
      }
    }
  };
  if (source.computer === undefined) walk("", 0);
  const kept = keptFiles(source, dataDir).filter(({ own }) => only(own));
  if (source.layout === "infinitary") for (const { own } of kept) if (own.endsWith(".served.jsonl")) sidecars.add(own);
  for (const { own, stored, entry } of source.kind === "grok" ? keptFolders(kept) : kept) {
    if (found.has(own) || (own.endsWith(".jsonl") && found.has(`${own}.zst`))) continue;
    const session = source.kind === "grok" ? { subagent: false } : sessionOf(source, own);
    if (!session) continue;
    found.set(own, { source, path: join(source.root, own), rel: own, stored, size: entry.size, mtimeMs: entry.mtimeMs, subagent: session.subagent });
  }
  const claudeCopies: WarehouseSource = { ...source, kind: "claude" };
  return [...found.values()].map((file) => (sidecars.has(sidecarOf(file.rel)) ? { ...file, source: claudeCopies } : file)).sort((a, b) => a.rel.localeCompare(b.rel));
}

/** A file of a source's in the archive (`own`, its path below the source's root). */
interface KeptFile {
  own: string;
  stored: string;
  entry: Pick<StoredFile, "size" | "mtimeMs">;
}

/** The Grok sessions `kept` holds, each one folder with its files' size and time together, as sessionFiles bookmarks one the CLI has. */
function keptFolders(kept: readonly KeptFile[]): KeptFile[] {
  const folders = new Map<string, KeptFile[]>();
  for (const file of kept) {
    const own = dirname(file.own);
    if (own.split("/").length === 2 && (GROK_FILES as readonly string[]).includes(basename(file.own))) folders.set(own, [...(folders.get(own) ?? []), file]);
  }
  return [...folders].flatMap(([own, files]) => {
    const chat = files.find((file) => basename(file.own) === "chat_history.jsonl");
    return chat ? [{ own, stored: chat.stored, entry: { size: files.reduce((n, f) => n + f.entry.size, 0), mtimeMs: Math.max(...files.map((f) => f.entry.mtimeMs)) } }] : [];
  });
}

/** Whether `own`, a file of a source's by its path below the root, is one a session is read by: a session, a Grok session's file or Infinitary's sidecar. */
const ofSession = (source: WarehouseSource, own: string): boolean =>
  source.kind === "grok" ? (GROK_FILES as readonly string[]).includes(basename(own)) : own.endsWith(".served.jsonl") || sessionOf(source, own) !== null;

/** The archive's copy of each of a source's files a session is read by; the others it keeps are thirty times as many. */
function keptFiles(source: WarehouseSource, dataDir: string | null): KeptFile[] {
  const { copies } = source;
  if (!copies || !dataDir) return [];
  const kept: KeptFile[] = [];
  withTranscriptIndex(dataDir, (index) => {
    for (const [rel, entry] of index.files(copies.source, copies.prefix ? { under: copies.prefix } : {})) {
      const own = copies.prefix ? rel.slice(copies.prefix.length + 1) : rel;
      if (ofSession(source, own)) kept.push({ own, stored: storedAt(dataDir, copies.source, rel, entry), entry });
    }
  });
  return kept;
}

/** Where the newest version of a file a transcripts source keeps is stored. */
const storedAt = (dataDir: string, name: string, rel: string, { versions }: StoredFile): string => join(transcriptsFolder(dataDir), name, versionFile(rel, versions));

/**
 * Where the archive keeps a copy of each tool's session file, by the tool's own path: for a session the index still
 * names by a file its tool has since deleted, or that was only ever another computer's (the word index reads it there:
 * ../words/sync.ts).
 */
export function keptCopies(dataDir: string, sources: readonly WarehouseSource[] = everySource(dataDir)): Map<string, string> {
  return withTranscriptIndex(dataDir, () => new Map(sources.flatMap((source) => keptFiles(source, dataDir).map(({ own, stored }) => [join(source.root, own), stored] as const))));
}

/** The archive's copy of one tool's session file, `path`, asked for alone: as keptCopies has it, the last source's that keeps one. */
export const keptCopyOf = (dataDir: string, path: string): string | undefined =>
  withTranscriptIndex(dataDir, (index) =>
    everySource(dataDir).flatMap(({ root, copies }) => {
      if (!copies || !path.startsWith(root + sep)) return [];
      const rel = posix.join(copies.prefix, relative(root, path).split(sep).join("/"));
      const entry = index.file(copies.source, rel);
      return entry ? [storedAt(dataDir, copies.source, rel, entry)] : [];
    }).at(-1));
