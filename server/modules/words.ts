// The plain words for a module that needs its owner (docs/modules.md's "Modules"): for each step a module can stop at
// as the server starts (installed.ts's BrokenStage), for its work that stopped since, for each way it can have changed
// since the server started, and for a start without modules, one sentence for what happened and one for what to do,
// with the technical reason beside them as the detail. One table, read by the Modules page's answer (listAnswer.ts)
// and meant for the agents' door (mcp/guide.ts), so a person and an agent are told a module's trouble in the same
// words. The sentences are those the archive's owner picked on the board of the Modules page; where the reason itself
// says which of two things to do (a module written for a later SDK or an earlier one: installed.ts's sdkOutside), they
// follow it. Pure: words from words.

import type { WorkStopped } from "./record.ts";
import type { BrokenStage } from "./installed.ts";
import { SDK_NAME } from "../../src/sdkVersion.ts";

/** What happened, in a plain sentence; what to do, in another; the technical reason, when there is one beside them; and when it happened, for what happened at a moment. */
export interface PlainWords {
  readonly says: string;
  readonly todo: string;
  readonly detail?: string;
  /** An ISO instant. */
  readonly at?: string;
}

/** What to do about a module whose code is at fault. */
const FIX = "Update or fix the module.";

/**
 * Node's words when a module imports the SDK by its name (src/sdkVersion.ts's SDK_NAME) and the checkout has no link to
 * itself in its node_modules: the link npm makes from the root's package.json, so one not installed since the name came
 * lacks it. The module is not at fault, and updating it mends nothing.
 */
const NO_SDK_BY_NAME = new RegExp(`Cannot find package '${SDK_NAME}'`);

/** What to do about a change the running server has not taken up. */
export const RESTART_TO_APPLY = "Restart the server to apply.";

/** How sdkOutside's sentence ends, by which way to go: the life archive is behind the module, ahead of it, or it cannot be told. */
const RANGE_WAYS = [
  { ends: ": update the life archive", says: "It was written for a newer version of life archive.", todo: "Update life archive." },
  { ends: ": update the module", says: "It was written for an older version of life archive.", todo: "Update the module." },
  { ends: ": update the module or the life archive", says: "It was written for another version of life archive.", todo: "Update the module or life archive." },
] as const;

/** The words for a module refused for its SDK range, by the way its reason (sdkOutside's sentence) says to go; "another version" when it says none. */
function rangeWords(problem: string): Omit<PlainWords, "detail"> {
  const way = RANGE_WAYS.find(({ ends }) => problem.trimEnd().endsWith(ends)) ?? RANGE_WAYS[2];
  return { says: way.says, todo: way.todo };
}

/** A sentence as written, with its full stop. */
const sentence = (words: string): string => {
  const trimmed = words.replace(/\s+/g, " ").trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/**
 * The words for a module broken at `stage` for `problem`. A module refused for a claim already has a plain sentence
 * (claims.ts's refusalSentence, naming the claim and its holder): it is what happened, with no detail beside it, and
 * what to do depends on whether its holder is another module or the life archive itself, which no switch turns off.
 * For every other step `problem` is the detail.
 */
export const BROKEN_WORDS: Record<BrokenStage, (problem: string, says?: string) => PlainWords> = {
  manifest: (problem) => ({ says: "Its package.json, the file that says what the module is, could not be read.", todo: FIX, detail: problem }),
  range: (problem) => ({ ...rangeWords(problem), detail: problem }),
  import: (problem) =>
    NO_SDK_BY_NAME.test(problem)
      ? { says: "Its code could not be loaded, because this copy of the life archive has not been installed since it was last updated.", todo: "Run npm install in the life archive's folder, then start it again.", detail: problem }
      : { says: "Its code could not be loaded.", todo: FIX, detail: problem },
  declarations: (problem) => ({ says: "Its code describes itself in a way the life archive cannot accept.", todo: FIX, detail: problem }),
  claims: (problem, says) => ({
    says: says ?? sentence(problem),
    todo: /\bthe life archive itself\b/.test(problem) ? "Switch it off, or update the module." : "Switch one of the two off, or update the module.",
  }),
  database: (problem) => ({ says: "Its database could not be opened.", todo: "The detail says why.", detail: problem }),
  hooks: (problem) => ({ says: "It failed as it started.", todo: FIX, detail: problem }),
};

/** The words for a module broken at `stage` for `problem`; `says`, when the module's own reason came with a plain sentence (a claim another holds), is what happened. */
export const brokenWords = (stage: BrokenStage, problem: string, says?: string): PlainWords => BROKEN_WORDS[stage](problem, says);

/** The words for a running module whose work failed or died (record.ts's WorkStopped; work that simply ended is no fault, and has none): how and why are the detail, and when is `at`. */
export const stoppedWords = ({ at, how, why }: WorkStopped): PlainWords => ({
  says: "It is on, but its background work has stopped.",
  todo: "Restart the server.",
  detail: `its work ${how}: ${why}`,
  at: new Date(at).toISOString(),
});

/** A version as a sentence says it: as written, or "none" for a module that states none. */
const versionWords = (version: string | undefined): string => version ?? "none";

/**
 * Each way a module can have changed since the server started, judged by what is on disk now against what the server
 * started with (listAnswer.ts): switched off or on; its version changed; its code now in another folder; added; its folder gone, or no longer named;
 * one broken as it started at its package.json or its range that would load now; and one that would not load now, at
 * `stage` for `problem`, which a restart would not mend.
 */
export type ModuleChange =
  | { readonly kind: "switched-off" }
  | { readonly kind: "switched-on" }
  | { readonly kind: "version"; readonly from?: string; readonly to?: string }
  | { readonly kind: "moved"; readonly from: string; readonly to: string }
  | { readonly kind: "added" }
  | { readonly kind: "gone" }
  | { readonly kind: "mended" }
  | { readonly kind: "would-not-load"; readonly stage: BrokenStage; readonly problem: string };

/** The words for each change: what changed, and to restart the server to apply it; for one that would not load now, what to do about that instead. */
export function changeWords(change: ModuleChange): PlainWords {
  const since = "since the server started";
  switch (change.kind) {
    case "switched-off":
      return { says: `Switched off ${since}.`, todo: RESTART_TO_APPLY };
    case "switched-on":
      return { says: `Switched on ${since}.`, todo: RESTART_TO_APPLY };
    case "version":
      return { says: `Its version changed ${since}, from ${versionWords(change.from)} to ${versionWords(change.to)}.`, todo: RESTART_TO_APPLY };
    case "moved":
      return { says: `Its code's folder changed ${since}.`, todo: RESTART_TO_APPLY, detail: `At startup the server found it in ${change.from}; after a restart it comes from ${change.to}.` };
    case "added":
      return { says: `Added ${since}.`, todo: RESTART_TO_APPLY };
    case "gone":
      return { says: `Its folder has gone ${since}.`, todo: RESTART_TO_APPLY };
    case "mended":
      return { says: `Changed ${since}, and it should load now.`, todo: RESTART_TO_APPLY };
    case "would-not-load":
      return { says: `Changed ${since}, and it would not load as it is now.`, todo: brokenWords(change.stage, change.problem).todo, detail: change.problem };
  }
}

/**
 * A few words beside a module's state for the state a restart would leave it in (viewer/modulesWire.ts's `pending`):
 * switched on or off, broken (it would not load as it is now), or gone (its folder is).
 */
export const PENDING_WORDS = {
  on: "on after a restart",
  off: "off after a restart",
  broken: "broken after a restart",
  gone: "gone after a restart",
} as const;

/** The words for a start without modules (server/manager/coreOnly.ts): nothing is wrong with them, and how to end it. */
export const CORE_ONLY_WORDS: PlainWords = {
  says: "The server was started without modules. Nothing is wrong with them: they were not loaded.",
  todo: "To bring them back, run npm run modules -- core-only off, then restart.",
};


/**
 * The words for settings that cannot be read now (settings.json changed since the server started, into something it
 * cannot use): what the page shows is by the settings the server started with, and the next start will refuse them.
 */
export const settingsUnreadableWords = (error: Error): PlainWords => ({
  says: "The settings cannot be read as they are now, so what is shown is as the server started.",
  todo: "Fix settings.json: the server will not start again until it reads. The detail says what is wrong.",
  detail: error.message,
});
