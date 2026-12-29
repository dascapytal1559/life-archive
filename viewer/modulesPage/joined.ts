// What the Modules page draws, worked out from the server's answer (modulesWire.ts's ModulesAnswer) joined with what this
// browser knows itself (modules.ts's pageHalfOutcomes: each module's page half loaded, failed with the error's message,
// or left out for a claim, with a sentence): every module with all that needs the owner about it, those first; each
// thing that needs him as a row of "Needs attention" (what is no one module's, as the archive's, first), red for something
// wrong and amber for a restart waiting; and the
// few words the page writes of its own (where a module's code is). Plain functions, so a test reads them without a page.
//
// The server's sentences (what happened, what to do, the detail) are drawn as it gives them. A page half that did not
// load, or was left out, is the browser's own news, which the server cannot know: it is said here in the same shape, and
// not at all for a module the server already says is broken (its page half was never loaded then, so there is none).

import type { PageHalfOutcome, Refusal } from "../modules.ts";
import type { ModuleNeeds, ModuleRow, ModulesAnswer } from "../modulesWire.ts";

/** How a thing that needs the owner stands out: red for something broken or stopped, amber for a restart waiting. */
export type NeedTone = "out" | "mild";

/** What needs the owner about a module, with its tone; `page` for what this browser found of its page half. */
export interface Need extends ModuleNeeds {
  tone: NeedTone;
  page?: "failed" | "refused";
}

/** A module as the page shows it: the server's row, and every thing that needs the owner about it, the most pressing first. */
export interface Joined {
  module: ModuleRow;
  needs: readonly Need[];
}

/** One row of "Needs attention": one thing, and the module it is about (null for the archive's own, no one module's). */
export interface AttentionRow {
  module: ModuleRow | null;
  need: Need;
}

/** What to do about a page half that failed to load in this browser, and about one left out for a claim. */
export const PAGE_FAILED_SAYS = "Its page could not be shown.";
export const PAGE_FAILED_TODO = "Reload the page. If it still fails, update or fix the module.";
export const PAGE_REFUSED_TODO: Record<Refusal, string> = {
  declares: "Update or fix the module.",
  core: "Switch it off, or update the module.",
  module: "Switch one of the two off, or update the module.",
};

/** A need's tone: a change since the start waits on a restart; anything else is something wrong. */
export const toneOf = (kind: ModuleNeeds["kind"]): NeedTone => (kind === "changed" ? "mild" : "out");

/**
 * What this browser knows that needs the owner about `module`'s page half, or null: a page half that failed to load
 * (the error's message as the detail), or one left out for a claim (its sentence is what happened, plain already).
 * Nothing for one the server says is broken: the server's own words say it, once.
 */
export function pageNeed(module: ModuleRow, outcome: PageHalfOutcome | undefined): Need | null {
  if (!outcome || outcome.state === "loaded" || module.state === "broken") return null;
  return outcome.state === "failed"
    ? { kind: "broken", says: PAGE_FAILED_SAYS, todo: PAGE_FAILED_TODO, detail: outcome.message, tone: "out", page: "failed" }
    : { kind: "broken", says: outcome.sentence, todo: PAGE_REFUSED_TODO[outcome.refusal], tone: "out", page: "refused" };
}

/** Where a module stands in the list: those that need the owner first, then those on, then the rest (off, not loaded). */
const rank = ({ module, needs }: Joined) => (needs.length > 0 ? 0 : module.state === "on" ? 1 : 2);

/**
 * Every module with all that needs the owner about it (the server's, then its page half's), in the page's order: those
 * that need him first, then those on, then the rest, each group in the server's order (by name).
 */
export function joinModules(answer: Pick<ModulesAnswer, "modules">, pageHalves: Readonly<Record<string, PageHalfOutcome>>): readonly Joined[] {
  const joined = answer.modules.map((module): Joined => {
    const page = pageNeed(module, pageHalves[module.id]);
    const needs = [...module.needs.map((need): Need => ({ ...need, tone: toneOf(need.kind) })), ...(page ? [page] : [])];
    return { module, needs: [...needs].sort((a, b) => Number(a.tone === "mild") - Number(b.tone === "mild")) };
  });
  return [...joined].sort((a, b) => rank(a) - rank(b));
}

/** What needs the owner that is no one module's (settings that cannot be read), each something wrong. */
export const archiveNeeds = (problems: readonly ModuleNeeds[]): readonly Need[] => problems.map((need) => ({ ...need, tone: "out" }));

/**
 * The rows of "Needs attention": what is no one module's first, then each thing that needs the owner about a module,
 * the red ones first, each kept beside its module's others.
 */
export function attentionRows(joined: readonly Joined[], problems: readonly ModuleNeeds[] = []): readonly AttentionRow[] {
  const rows = joined.flatMap(({ module, needs }) => needs.map((need) => ({ module, need })));
  return [...archiveNeeds(problems).map((need) => ({ module: null, need })), ...[...rows].sort((a, b) => Number(a.need.tone === "mild") - Number(b.need.tone === "mild"))];
}

/** The tone of everything that needs the owner together: red when anything is wrong, amber when all of it is a restart waiting, null for nothing. */
export function attentionTone(joined: readonly Joined[], problems: readonly ModuleNeeds[] = []): NeedTone | null {
  const tones = [...archiveNeeds(problems), ...joined.flatMap(({ needs }) => needs)].map((need) => need.tone);
  return tones.includes("out") ? "out" : tones.length > 0 ? "mild" : null;
}

/** Where a module's code is, in a few words; a folder of its own is said with its path as the words' note. */
export const fromWords = (from: ModuleRow["from"]): { words: string; path: string | null } =>
  from.kind === "checkout" ? { words: "With life archive", path: null } : { words: "A folder of its own", path: from.folder };
