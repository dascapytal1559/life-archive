// One owner per claim on the console's page, the page's half of the rule the server holds for its own claims
// (server/modules/claims.ts): a page key, a view's key, an address (a view's section under a page), what draws a
// table's rows and a calendar kind each have one owner. The life archive's own are held first,
// then each module's in the order claims are granted (the ids' order, unless told another), and a module whose page
// half claims what another holds, or declares what the console cannot take, is left out whole (settleViewers): none of
// its pages, tabs, row content or calendar kinds reach the console, and a stand-in page says why at the
// pages its manifest names that nobody else holds.
//
// One check answers both uses: registryFindings says each thing wrong with a registry, whose part it is, and for a
// claim another part holds, which; registryProblems is its lines alone, for the tests that keep a registry sound, and
// settleViewers reads it to say who is left out and why, as the registry loads (registry.ts).

import type { ViewerDefinition } from "../../sdk/viewer.ts";
import type { ModuleViewer, Refusal } from "../modules.ts";
import type { MenuPage } from "../wire.ts";
import { CONSOLE_PATH, isSlug } from "./address.ts";
import { ADDRESS_WORDS } from "./calendar/state.ts";
import type { Aspect, View } from "./registry.ts";

/** One owner's declarations in a registry: the life archive's own (owner null) or one module's page half. */
export interface PagePart {
  /** A module's id; null for the life archive's own. */
  readonly owner: string | null;
  readonly aspects: readonly Aspect[];
  readonly views: readonly View[];
  /** The tables whose rows' content it draws (`content`). */
  readonly content?: readonly { readonly kind: string }[];
  /** Its calendar kinds (`calendar`). */
  readonly calendar?: readonly { readonly kind: string; readonly options?: unknown }[];
  /** Its pages as its manifest names them (PageSettings' menuPages), when the server told them: its aspects must be these. */
  readonly manifest?: readonly string[];
}

/** What a part can claim that another may claim too. */
export type PageClaimKind = "page" | "view" | "address" | "row content" | "calendar kind" | "calendar word";

/** A claim: its kind and its name (a page's key, a view's key, an address's steps "events/tables", a table's kind, a calendar kind). */
export interface PageClaim {
  readonly kind: PageClaimKind;
  readonly name: string;
}

/** One thing wrong with a registry: whose it is (its part's index), in a line, and for a claim an earlier part holds, the claim and that part. */
export interface Finding {
  readonly part: number;
  readonly line: string;
  readonly claim?: PageClaim;
  readonly holder?: number;
}

/**
 * A module's pages as each of its two declarations says them: its viewer.tsx's aspects (`viewer`), and its manifest's
 * pages (`manifest`, its package.json's `lifeArchive.pages`), which the rail and the stand-in go by.
 */
export interface DeclaredPages {
  readonly id: string;
  readonly viewer: readonly string[];
  readonly manifest: readonly string[];
}

/** Where a module's two declarations of its pages disagree, each in a line. */
function pagesProblems({ id, viewer, manifest }: DeclaredPages): string[] {
  return [
    ...viewer.filter((key) => !manifest.includes(key)).map((key) => `module ${id}: its viewer.tsx has the page ${key}, which its package.json's lifeArchive.pages does not name`),
    ...manifest.filter((key) => !viewer.includes(key)).map((key) => `module ${id}: its package.json's lifeArchive.pages names the page ${key}, which its viewer.tsx does not have`),
  ];
}

const page = (name: string): PageClaim => ({ kind: "page", name });
const address = (name: string): PageClaim => ({ kind: "address", name });

/**
 * Everything wrong with the registry `parts` make together, in their order (the life archive's own first, then the
 * modules' in the order claims are granted): each a line, whose part it is, and where two parts claim one thing, the
 * claim, found on the later part and held by the earlier. Nothing for a sound registry.
 */
export function registryFindings(parts: readonly PagePart[]): Finding[] {
  const findings: Finding[] = [];
  const fault = (part: number, line: string) => findings.push({ part, line });
  // Two parts meeting on one claim: it is the later one's to answer for. Within one part it is that part's own fault.
  const meet = (a: number, b: number, line: string, claim: PageClaim) => {
    const [part, holder] = a >= b ? [a, b] : [b, a];
    findings.push(part === holder ? { part, line } : { part, line, claim, holder });
  };
  const aspects = parts.flatMap(({ aspects }, part) => aspects.map((aspect) => ({ part, aspect })));
  const views = parts.flatMap(({ views }, part) => views.map((view) => ({ part, view })));

  parts.forEach(({ owner, aspects, manifest }, part) => {
    if (owner === null || !manifest) return;
    for (const line of pagesProblems({ id: owner, viewer: aspects.map((aspect) => aspect.key), manifest })) fault(part, line);
  });

  const aspectKeys = new Map<string, number>();
  for (const { part, aspect } of aspects) {
    if (!isSlug(aspect.key)) fault(part, `aspect ${JSON.stringify(aspect.key)}: its key is not a slug (lowercase words joined by dashes)`);
    const held = aspectKeys.get(aspect.key);
    if (held !== undefined) meet(part, held, `aspect ${aspect.key}: two aspects have this key`, page(aspect.key));
    else aspectKeys.set(aspect.key, part);
    if (!aspect.label.trim()) fault(part, `aspect ${aspect.key}: no label`);
    if (!views.some(({ view }) => view.aspects.includes(aspect.key))) fault(part, `aspect ${aspect.key}: no view sits under it`);
  }

  const viewKeys = new Map<string, number>();
  const sections = new Map<string, number>();
  for (const { part, view } of views) {
    const held = viewKeys.get(view.key);
    if (held !== undefined) meet(part, held, `view ${view.key}: two views have this key`, { kind: "view", name: view.key });
    else viewKeys.set(view.key, part);
    if (!view.label.trim()) fault(part, `view ${view.key}: no label`);
    if (!isSlug(view.section)) fault(part, `view ${view.key}: its section ${JSON.stringify(view.section)} is not a slug`);
    if (view.aspects.length === 0) fault(part, `view ${view.key}: under no aspect`);
    for (const key of view.aspects) {
      if (!aspectKeys.has(key)) fault(part, `view ${view.key}: no aspect ${key}`);
      const at = `${key}/${view.section}`;
      const there = sections.get(at);
      if (there !== undefined) meet(part, there, `view ${view.key}: another view is already at ${at}`, address(at));
      else sections.set(at, part);
    }
  }

  const contents = new Map<string, number>();
  const kinds = new Map<string, number>();
  const core = parts.findIndex(({ owner }) => owner === null);
  parts.forEach(({ content = [], calendar = [] }, part) => {
    for (const { kind } of content) {
      const held = contents.get(kind);
      if (held !== undefined) meet(part, held, `content ${kind}: what draws this table's rows is declared twice`, { kind: "row content", name: kind });
      else contents.set(kind, part);
    }
    for (const { kind, options } of calendar) {
      const held = kinds.get(kind);
      if (held !== undefined) meet(part, held, `calendar kind ${kind}: declared twice`, { kind: "calendar kind", name: kind });
      else kinds.set(kind, part);
      // A kind's chip's menu is kept in the calendar's address under the kind's key (calendar/state.ts), which must not be a word the address uses itself.
      if (options && ADDRESS_WORDS.includes(kind)) {
        const line = `calendar kind ${kind}: its menu's ticks would be kept in the calendar's address under ${kind}=, a word the address uses itself`;
        if (core >= 0) meet(part, core, line, { kind: "calendar word", name: kind });
        else fault(part, line);
      }
    }
  });
  return findings;
}

/**
 * What is wrong with a registry, each in a line; nothing for a sound one. `modules` is the modules' pages as each of
 * their two declarations says them (registry.ts's declaredPages), which must agree. The lines of registryFindings over
 * the registry as one part.
 */
export function registryProblems(aspects: readonly Aspect[], views: readonly View[], modules: readonly DeclaredPages[] = []): string[] {
  return [...modules.flatMap(pagesProblems), ...registryFindings([{ owner: null, aspects, views }]).map(({ line }) => line)];
}

/** How each claim is said in a sentence. */
const CLAIM_WORDS: Readonly<Record<PageClaimKind, (name: string) => string>> = {
  page: (name) => `the page ${name}`,
  view: (name) => `the view ${name}`,
  address: (name) => `the address ${CONSOLE_PATH}/${name}`,
  "row content": (name) => `what draws the ${name} table's rows`,
  "calendar kind": (name) => `the calendar kind ${name}`,
  "calendar word": (name) => `${name}= in the calendar's address`,
};

/** "Journal's", "Rituals'". */
export const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

/** A module's page half as a part of the registry: what it declares, and its pages as its manifest names them (`pages`, as the server told them). */
function partOf(id: string, viewer: ViewerDefinition, pages: Readonly<Record<string, readonly MenuPage[]>> | undefined): PagePart {
  return { owner: id, aspects: viewer.aspects, views: viewer.views, content: viewer.content, calendar: viewer.calendar, manifest: pages?.[id]?.map(({ key }) => key) };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
/** An icon by name, or a drawing (a path, or a box and its body). */
const isIcon = (value: unknown) => isText(value) || (isRecord(value) && (isText(value.path) || (isText(value.viewBox) && "body" in value)));

/**
 * What of a page half is not of the shape the registry reads, in a line; null for one that is. The checks above read
 * its declarations as their types say, and a module's viewer.tsx is code the console did not write: one that is not
 * of that shape is left out rather than read, so it can never stop the console as it loads.
 */
export function shapeProblem(viewer: ViewerDefinition): string | null {
  for (const aspect of viewer.aspects as readonly unknown[]) {
    if (!isRecord(aspect) || !isText(aspect.key) || !isText(aspect.label) || !isIcon(aspect.icon)) return `an aspect is not of an aspect's shape (a key, a label, an icon): ${JSON.stringify(isRecord(aspect) ? aspect.key : aspect)}`;
  }
  for (const view of viewer.views as readonly unknown[]) {
    const fine = isRecord(view) && isText(view.key) && isText(view.label) && isText(view.section) && Array.isArray(view.aspects) && view.aspects.every(isText)
      && typeof view.component === "function";
    if (!fine) return `a view is not of a view's shape (a key, a label, its aspects, a section, a component): ${JSON.stringify(isRecord(view) ? view.key : view)}`;
  }
  const { content, calendar, tableIcons } = viewer as { content?: unknown; calendar?: unknown; tableIcons?: unknown };
  for (const [name, list] of [["content", content], ["calendar", calendar]] as const) {
    if (list !== undefined && !(Array.isArray(list) && list.every((item) => isRecord(item) && isText(item.kind)))) return `its ${name} is not a list, each with a kind`;
  }
  const kindWithoutIcon = (calendar as readonly Record<string, unknown>[] | undefined)?.find((kind) => !isIcon(kind.icon));
  if (kindWithoutIcon) return `its calendar kind ${kindWithoutIcon.kind} has no icon (a name or a drawing)`;
  if (tableIcons !== undefined && !(isRecord(tableIcons) && Object.values(tableIcons).every(isIcon))) return "its table icons are not icons (a name or a drawing) by tables";
  return null;
}

/** What stands in for a module's page half the console does not show: why, and whether it failed to load or was left out. */
export type StandIn = (id: string, why: string, how: "failed" | "refused") => ViewerDefinition;

export interface SettleOptions {
  /** The modules' ids in the order their claims are granted; one it does not name after them. The order given, when none is. */
  readonly order?: readonly string[];
  /** Each module's pages as its manifest names them, as the server told the page (PageSettings' menuPages): none from an older server. */
  readonly pages?: Readonly<Record<string, readonly MenuPage[]>>;
  /** A module's name in a sentence. */
  readonly nameOf: (id: string) => string;
  /** The page standing in for a module's page half that failed to load or was left out (registry.ts's moduleStandIn). */
  readonly standIn: StandIn;
}

/** The modules' page halves as the console holds them (settleViewers). */
export interface Settled {
  /** Each module's page half in the order given: loaded, failed to load, or left out (`refused`, the sentence saying why). */
  readonly judged: readonly ModuleViewer[];
  /** What the console shows of each, in the order given: its page half, or the page standing in for it; none for a stand-in whose every page another holds. */
  readonly shown: readonly { readonly id: string; readonly viewer: ViewerDefinition }[];
}

/** `modules` in the order claims are granted: by `order`, those it does not name after, in the order given. */
function claimOrder<T extends { readonly id: string }>(modules: readonly T[], order: readonly string[] | undefined): T[] {
  if (!order) return [...modules];
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : Number.POSITIVE_INFINITY);
  // Array.prototype.sort is stable, so the modules `order` does not name keep the order given.
  return [...modules].sort((a, b) => (place(a.id) < place(b.id) ? -1 : place(a.id) > place(b.id) ? 1 : 0));
}

/** The page keys `parts` hold. */
const pagesHeld = (parts: readonly PagePart[]): Set<string> => new Set(parts.flatMap(({ aspects }) => aspects.map((aspect) => aspect.key)));

/**
 * A stand-in without the pages another holds (the holder's page is there): its view under those left, or none at all
 * when every page it had is held. One with no page of its own (a tab on Events) is as it was.
 */
function yielding(standIn: ViewerDefinition, held: ReadonlySet<string>): ViewerDefinition | null {
  if (standIn.aspects.length === 0) return standIn;
  const free = standIn.aspects.filter((aspect) => !held.has(aspect.key));
  if (free.length === standIn.aspects.length) return standIn;
  if (free.length === 0) return null;
  const keys = free.map((aspect) => aspect.key);
  return { aspects: free, views: standIn.views.map((view) => ({ ...view, aspects: keys })) };
}

/** A module's page half as the registry is settled: what it was judged, and what the console shows of it (none: nothing). */
interface Entry {
  readonly id: string;
  judged: ModuleViewer;
  viewer: ViewerDefinition | null;
  /** Whether `viewer` stands in for its page half (one that failed to load, or was left out). */
  standIn: boolean;
}

/**
 * Holds the modules' page halves (`loaded`, as viewer/modules.ts loaded them) to one owner per claim, `core` (the life
 * archive's own pages and views) holding its own before any module: each module's claims in `order`, and one that
 * claims what the core or an earlier module holds, or declares what the console cannot take (its declarations not of
 * the registry's shape, its pages not its manifest's, a tab under no page there is), is left out whole, said in one
 * sentence (`refused`), and the modules after it are judged without it. A module, once left out, stays out.
 *
 * A module left out, or whose page half did not load, gets a stand-in page saying so (`standIn`). One that did not
 * load holds its manifest's pages in its place among the modules, as the module would; one left out holds nothing:
 * its stand-in comes after every module, at the pages its manifest names that nobody holds, and none at all when
 * another holds every one (the holder's page is there). A stand-in that meets another's claim all the same is not shown.
 */
export function settleViewers(core: { readonly aspects: readonly Aspect[]; readonly views: readonly View[] }, loaded: readonly ModuleViewer[], options: SettleOptions): Settled {
  const { order, pages, nameOf, standIn } = options;
  const corePart: PagePart = { owner: null, ...core };
  const leftOut = (id: string, sentence: string, refusal: Refusal): Entry => ({ id, judged: { id, refused: sentence, refusal }, viewer: standIn(id, sentence, "refused"), standIn: true });
  const entries = claimOrder(loaded, order).map((module): Entry => {
    if (module.viewer) {
      const shape = shapeProblem(module.viewer);
      return shape ? leftOut(module.id, `${possessive(nameOf(module.id))} page is not shown: the console cannot take what its viewer.tsx declares (${shape}).`, "declares") : { id: module.id, judged: module, viewer: module.viewer, standIn: false };
    }
    const failed = module.failed !== undefined;
    return { id: module.id, judged: module, viewer: standIn(module.id, module.failed ?? module.refused, failed ? "failed" : "refused"), standIn: true };
  });
  const partOfEntry = (entry: Entry): PagePart => (entry.standIn ? { owner: entry.id, aspects: entry.viewer!.aspects, views: entry.viewer!.views } : partOf(entry.id, entry.viewer!, pages));

  for (;;) {
    const shown = entries.filter((entry) => entry.viewer !== null);
    const placed = [...shown.filter((entry) => entry.judged.refused === undefined), ...shown.filter((entry) => entry.judged.refused !== undefined)];
    const parts = [corePart, ...placed.map(partOfEntry)];
    const findings = registryFindings(parts);
    const index = parts.findIndex((_, part) => part > 0 && findings.some((finding) => finding.part === part));
    if (index < 0) break;
    const entry = placed[index - 1]!;
    if (entry.standIn) {
      // A stand-in meeting another's claim yields the pages another holds; one that meets it all the same is not shown.
      const yielded = yielding(entry.viewer!, pagesHeld(parts.filter((_, part) => part !== index)));
      entry.viewer = yielded === entry.viewer ? null : yielded;
      continue;
    }
    const found = findings.filter((finding) => finding.part === index);
    const met = found.find((finding) => finding.claim !== undefined);
    const name = possessive(nameOf(entry.id));
    const holder = met && parts[met.holder!]!.owner;
    const sentence = met
      ? `${name} page is not shown: it claims ${CLAIM_WORDS[met.claim!.kind](met.claim!.name)}, which ${holder === null ? "the life archive" : nameOf(holder!)} holds.`
      : `${name} page is not shown: the console cannot take what its viewer.tsx declares (${found[0]!.line}).`;
    Object.assign(entry, leftOut(entry.id, sentence, !met ? "declares" : holder === null ? "core" : "module"));
  }

  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return {
    judged: loaded.map((module) => byId.get(module.id)!.judged),
    shown: loaded.flatMap((module) => {
      const { viewer } = byId.get(module.id)!;
      return viewer ? [{ id: module.id, viewer }] : [];
    }),
  };
}
