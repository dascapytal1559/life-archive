// A round's bridge, whatever carries it (docs/site-host.md's "Rounds"): the tools a round (a model told to follow its
// playbook) is given in place of a browser, a shell and files of its own, and the one way it reaches the browser. Two
// bridges are built on it, each with its own transport and its own downloads:
//
//   the site host's    roundBridge.ts, in a container beside the signed-in browser: MCP's streamable HTTP, the
//                      round's rules from its job's round.json, each reported download locked to the archive's key
//   this Mac's         friend map's jobs/macExports/bridge.ts, started by the round's model on this Mac: MCP's stdio,
//                      the same rules from friend map's code, a reported download hashed where it lies
//
// What it lets a round do, and no more, is what its rules (RoundRules) and its downloads (RoundDownloads) say:
//
//   plan               the round's plan and settings (plan.json, settings.json in its folder)
//   open_page          one of the rules' `pages`, by its name: no other address is ever opened by the round
//   read_page          the page as browser.ts's read gives it: a query or a node's subtree; on every page but those
//                      under one of the rules' `open` (guardedBut), only dialogs, menus and buttons, so never
//                      someone's conversations, whatever address a click led to
//   click, type_text   a click on a node of the last read; text typed into a box of it, never a password box
//   reenter_password   the rules' `logins.password` site's login typed by the sign-in loop (signIn.ts) where the page
//   enter_pin          asks for it, only where it is sealed for, and the `logins.pin` site's PIN into the code box of
//                      the dialog sealed with it, only on a page that asks for the password or PIN itself, never
//                      one asking only for a username (signIn.ts's withSecret): from the logins handed to the round
//                      (login.ts), never seen by the round; how each ended (accepted, stopped, refused) written to
//                      fills.jsonl for the vault's trail
//   downloads          what the downloads list: names and sizes, never their contents
//   rename_download    a download renamed, to a name one of the rules' `files` allows
//   report             one event, appended to events.jsonl with an id, the time and the plan's round; a `files` list
//                      of the reported platform's downloads, each given its size and SHA-256, and kept as the
//                      downloads keep them, all or none, before the event naming them is written
//   wait               a pause of up to a minute, cut short when a stop its owner was finishing is over
//
// Where the bridge can ask the owner itself (BridgeOptions.ownerStop, this Mac's), a needs-user report does: until they
// have finished, no tool of the round's reaches the page, and `wait` says how that ended. A stop that fails leaves it
// so for good: the tab may still hold what they typed, and the round is told to end. The report's event says `asked` when
// it did, and only then.
//
// One call at a time, in the order they came, whatever the transport: no two calls ever drive the tab at once. A
// JSON-RPC batch is not taken (MCP has none). Each call is said, by its name and how it went (refused, a fill's
// status, a report's kind and platform), never its arguments, what it read or a refusal's words, which may quote them. Plain TypeScript run by Node's
// own type stripping, with no package (session.ts says why).

import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { appendFile, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { guardedBut, type Tab } from "./browser.ts";
import { Refused } from "./cdp.ts";
import type { LoginSource } from "./login.ts";
import type { SignInAnswer, Typed } from "./signIn.ts";

/** The files of a round's folder the bridge reads and writes. */
export const ROUND_FILES = { plan: "plan.json", settings: "settings.json", events: "events.jsonl", fills: "fills.jsonl" } as const;

/** What a round may do: its pages by name, the places it reads whole, the logins it types, and its downloads' names by platform. */
export interface RoundRules {
  readonly pages: Readonly<Record<string, string>>;
  /** Origins, or an origin and a path, read whole (browser.ts's guardedBut). */
  readonly open: readonly string[];
  /** The vault's sites whose logins it types: a password into a re-entry box, a PIN into its dialog. */
  readonly logins: { readonly password?: string; readonly pin?: string };
  /** The names a platform's downloads are reported by, by the platform's id. */
  readonly files: Readonly<Record<string, RegExp>>;
}

/** A reported download, as its event names it. */
export interface ReportedFile {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** Where a round's downloads are, and how a reported one is kept. */
export interface RoundDownloads {
  /** What `downloads` answers with. */
  readonly list: () => Promise<unknown[]>;
  /** The path of the download a bare name names, where the round may see one; null otherwise. */
  readonly find: (name: string) => string | null;
  /**
   * The reported downloads kept, all or none: each one's size and SHA-256, and what is done once the event naming them
   * is written. A failure leaves nothing kept, and no event is written.
   */
  readonly keep: (files: ReadonlyArray<{ readonly name: string; readonly path: string }>) => Promise<{ files: ReportedFile[]; written: () => Promise<void> }>;
  /** What the round is told of them: `downloads`' description, and what a report does with them. */
  readonly told: { readonly downloads: string; readonly report: string };
}

export interface BridgeOptions {
  /** The server's name, as `initialize` gives it. */
  readonly name: string;
  /** The round's folder: plan.json, settings.json, events.jsonl, fills.jsonl. */
  readonly folder: string;
  /** The mode fills.jsonl is made with, where its reader is its owner (the Mac); on the site host the gate reads it as the folder's group. */
  readonly fillsMode?: number;
  readonly rules: RoundRules;
  readonly downloads: RoundDownloads;
  /** The round's tab, taken at the first call that needs it; taken again at the next when that failed. */
  readonly tab: () => Promise<Tab>;
  /** The logins handed to this round. */
  readonly logins: LoginSource;
  /**
   * What asks the owner for what a round stopped at (its report's `stop` and `platform`), on the tab as it stands, and
   * answers whether they finished it: once the tab holds nothing they typed, and failing when it may hold any still.
   * Null when that stop is not for them to finish on the page. With no `tab`, which could not be had, a stop that is
   * ends not finished, and they are asked for nothing: nobody knows what its page asks.
   */
  readonly ownerStop?: (stop: { readonly stop: string; readonly platform: string; readonly tab: Tab | null }) => (() => Promise<{ readonly finished: boolean }>) | null;
  /** Where each call is said. */
  readonly say: (line: string) => void;
}

/** The tools that reach the page: refused while its owner is finishing a stop on it. */
const ON_THE_PAGE: ReadonlySet<string> = new Set(["open_page", "read_page", "click", "type_text", "reenter_password", "enter_pin"]);

/** A stop its owner is asked for: over once it says how it ended. */
interface AskedStop {
  readonly over: Promise<unknown>;
  end: "finished" | "not finished" | "not cleared" | null;
}

const NOT_CLEARED = "the page could not be cleared of what the captain typed, so nothing reaches it again this round: report `round`, and end";

export interface RoundBridge {
  readonly tools: ReadonlyArray<{ name: string; description: string; inputSchema: object }>;
  /** One tool call, in its turn: its answer, or a Refused for the round to see. */
  readonly call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  /** The answer to one JSON-RPC message, or null for a notification. */
  readonly answer: (message: unknown) => Promise<object | null>;
  /** The round's tab, when one was taken. */
  readonly tabTaken: () => Tab | null;
}

export const sha256 = (path: string) =>
  new Promise<string>((done, fail) => {
    const hash = createHash("sha256");
    createReadStream(path).on("data", (chunk) => hash.update(chunk)).on("error", fail).on("end", () => done(hash.digest("hex")));
  });

/** A reported download's size and hash, where it lies: a keep that keeps nothing else. */
export const hashed = async (files: ReadonlyArray<{ readonly name: string; readonly path: string }>) => {
  const done: ReportedFile[] = [];
  for (const { name, path } of files) done.push({ name, bytes: (await stat(path)).size, sha256: await sha256(path) });
  return { files: done, written: async () => {} };
};

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value) throw new Refused(`${name} is required`);
  return value;
};

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });

export function roundBridge(options: BridgeOptions): RoundBridge {
  const { folder, rules, downloads, say } = options;
  const isGuarded = guardedBut(rules.open);
  const pageNames = Object.keys(rules.pages);

  let tab: Tab | null = null;
  const theTab = async () => (tab ??= await options.tab());

  /** The stop its owner is finishing, or finished since the round last waited. */
  let stopped: AskedStop | null = null;
  /** Whether the owner is asked for `stop` by the stop itself, which then says how it ended. Refused while the round has not heard how the one before ended: reported again, it would be asked for twice, or after they had given it. */
  const askOwner = async (stop: string, platform: string): Promise<boolean> => {
    if (!options.ownerStop) return false;
    const on = await theTab().catch(() => null);
    const asking = options.ownerStop({ stop, platform, tab: on });
    if (!asking) return false;
    if (stopped?.end === "not cleared") throw new Refused(NOT_CLEARED);
    if (stopped) throw new Refused("the captain was already asked for what the page shows: `wait` until it answers how that ended");
    const now: AskedStop = {
      end: null,
      over: asking().then(({ finished }) => {
        now.end = finished ? "finished" : "not finished";
      }, () => {
        now.end = "not cleared";
      }),
    };
    stopped = now;
    return true;
  };

  let queue: Promise<unknown> = Promise.resolve();
  /** `work` run once every call before it has ended. */
  const inTurn = <A>(work: () => Promise<A>): Promise<A> => {
    const turn = queue.then(work);
    queue = turn.catch(() => {});
    return turn;
  };

  const readJson = (file: string): unknown => {
    try {
      return JSON.parse(readFileSync(join(folder, file), "utf8"));
    } catch {
      return null;
    }
  };

  /** A download by its bare name, where the round may see it. */
  const download = (name: string): string => {
    const path = downloads.find(name);
    if (!path) throw new Refused(`there is no download ${JSON.stringify(name.slice(0, 60))}`);
    return path;
  };

  /** Whether `name` is a name any platform's downloads are reported by. */
  const isFileName = (name: string) => Object.values(rules.files).some((pattern) => pattern.test(name));

  async function report(args: Record<string, unknown>): Promise<{ written: string }> {
    const { kind, files, ...rest } = args;
    if (typeof kind !== "string" || !/^[a-z-]{2,20}$/.test(kind)) throw new Refused("kind is one of the playbook's event kinds");
    const event: Record<string, unknown> = { id: randomUUID(), at: new Date().toISOString(), kind };
    for (const [key, value] of Object.entries(rest)) {
      if (!/^[a-z]{2,12}$/.test(key) || (typeof value !== "string" && typeof value !== "number")) throw new Refused(`${key} is not a field an event takes`);
      event[key] = typeof value === "string" ? value.slice(0, 200) : value;
    }
    // Its owner is told of the stop by its platform's own name, so a name of the round's making is refused, not passed on.
    if (kind === "needs-user" && options.ownerStop && (typeof rest.platform !== "string" || !Object.hasOwn(rules.files, rest.platform))) throw new Refused(`a stop is reported with its platform, one of ${Object.keys(rules.files).join(", ")}`);
    let written = async () => {};
    if (files !== undefined) {
      if (!Array.isArray(files) || files.length === 0) throw new Refused("files is a list of the downloads' names");
      const platform = rest.platform;
      if (Object.keys(rules.files).length === 0) throw new Refused("this round's rules name no platform's downloads (their files), so none can be reported");
      if (typeof platform !== "string" || !Object.hasOwn(rules.files, platform)) throw new Refused(`a download is reported with its platform, one of ${Object.keys(rules.files).join(", ")}`);
      const own = rules.files[platform]!;
      const names = files.map(String);
      const twice = names.find((name, n) => names.indexOf(name) !== n);
      if (twice !== undefined) throw new Refused(`${twice} is named twice`);
      const found = names.map((name) => {
        // A name of another platform's is not this platform's (Accounts Center lists both profiles' exports): refused
        // here, so no event the collector would refuse at every run is ever written.
        if (!own.test(name)) throw new Refused(isFileName(name) ? `${name} is another platform's download, not ${platform}'s (${own.source})` : `${name} is not a name ${platform}'s downloads are reported by (${own.source}): rename it first`);
        return { name, path: download(name) };
      });
      const kept = await downloads.keep(found);
      event.files = kept.files;
      written = kept.written;
    }
    const round = (readJson(ROUND_FILES.plan) as { round?: unknown } | null)?.round;
    if (typeof round === "string") event.round = round;
    // Asked first, so the event says whether it was: whoever collects the events tells the owner of the stops that were not. A field of the round's own is never true.
    if (kind === "needs-user" && typeof rest.stop === "string" && typeof rest.platform === "string" && (await askOwner(rest.stop, rest.platform))) event.asked = true;
    await appendFile(join(folder, ROUND_FILES.events), `${JSON.stringify(event)}\n`);
    await written();
    return { written: event.id as string };
  }

  /** How a sign-in ended, or that it was refused before the bridge typed anything, for the vault's trail (vault.ts's fillAnswer reads it): never the secret. */
  async function recordFill(site: string, fill: { page: string | null; outcome: "accepted" | "stopped" | "refused"; after?: string; why?: string; typed?: readonly Typed[]; shows?: string }): Promise<void> {
    const line = {
      id: randomUUID(), at: new Date().toISOString(), site, page: fill.page, outcome: fill.outcome,
      ...(fill.after ? { after: fill.after } : {}), ...(fill.why ? { why: fill.why.slice(0, 300) } : {}), ...(fill.typed ? { typed: fill.typed } : {}), ...(fill.shows ? { shows: fill.shows.slice(0, 600) } : {}),
    };
    await appendFile(join(folder, ROUND_FILES.fills), `${JSON.stringify(line)}\n`, { mode: options.fillsMode ?? 0o666 });
  }

  /** The tab's page, origin and path, for a refusal's line; null when there is none. */
  async function pageNow(): Promise<string | null> {
    try {
      return tab ? (await tab.read("zz-life-archive-nothing-zz", null, () => false, 1)).page : null;
    } catch {
      return null;
    }
  }

  /**
   * The login of `site`, the rules' for `what` (a password, a PIN), typed into the tab by the sign-in loop, recorded
   * however it ends. The round is told how it ended and, at a stop, why and what was typed: never what the page showed
   * (it reads the page by read_page, under its guard).
   */
  async function fill(site: string | undefined, what: string): Promise<Pick<SignInAnswer, "status" | "typed"> & { why?: string; owners?: true }> {
    if (!site) throw new Refused(`this round has no ${what} to type`);
    let done: SignInAnswer;
    try {
      // The login first: with none to be had, the browser is never touched.
      const login = options.logins.login(site);
      // Only where the page asks for the password or PIN itself: a page asking only for a username is not a re-entry.
      done = await (await theTab()).login(login, { withSecret: true });
    } catch (error) {
      await recordFill(site, { page: await pageNow(), outcome: "refused", why: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    await recordFill(site, { page: done.page, outcome: done.status, typed: done.typed, ...(done.after ? { after: done.after } : {}), ...(done.status === "stopped" ? { why: done.why } : {}), ...(done.shows ? { shows: done.shows } : {}) });
    return { status: done.status, typed: done.typed, ...(done.status === "stopped" ? { why: done.why } : {}), ...(done.owners ? { owners: true as const } : {}) };
  }

  async function run(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (stopped?.end === null && ON_THE_PAGE.has(name)) throw new Refused("the captain is finishing what the page asked: `wait` until it answers that they have, or that they did not");
    if (stopped?.end === "not cleared" && (ON_THE_PAGE.has(name) || name === "wait")) throw new Refused(NOT_CLEARED);
    switch (name) {
      case "plan":
        return { plan: readJson(ROUND_FILES.plan), settings: readJson(ROUND_FILES.settings) };
      case "open_page": {
        const page = text(args.page, "page");
        if (!Object.hasOwn(rules.pages, page)) throw new Refused(`the round opens only ${pageNames.join(", ")}`);
        return (await theTab()).navigate(rules.pages[page]!);
      }
      case "read_page":
        return (await theTab()).read(typeof args.query === "string" && args.query ? args.query : null, typeof args.within === "string" && args.within ? args.within : null, isGuarded);
      case "click":
        return (await theTab()).click(text(args.ref, "ref"));
      case "type_text":
        return (await theTab()).typeText(text(args.ref, "ref"), text(args.text, "text").slice(0, 100));
      case "reenter_password":
        return fill(rules.logins.password, "password");
      case "enter_pin":
        return fill(rules.logins.pin, "PIN");
      case "downloads":
        return { files: await downloads.list() };
      case "rename_download": {
        const from = download(text(args.from, "from"));
        const to = text(args.to, "to");
        if (!isFileName(to) || existsSync(join(dirname(from), to))) throw new Refused(`${to} is not a name this round's downloads may take, or is taken`);
        await rename(from, join(dirname(from), to));
        return {};
      }
      case "report":
        return report(args);
      case "wait": {
        const seconds = Math.min(60, Math.max(1, Number(args.seconds) || 1));
        const asked = stopped;
        let timer: ReturnType<typeof setTimeout>;
        await Promise.race([new Promise((done) => (timer = setTimeout(done, seconds * 1000))), ...(asked ? [asked.over] : [])]);
        clearTimeout(timer!);
        if (!asked) return { waited: seconds };
        if (asked.end === "not cleared") return run(name, args);
        if (asked.end !== null) stopped = null;
        return { waited: seconds, captain: asked.end ?? "still at it" };
      }
      default:
        throw new Refused(`there is no tool ${name}`);
    }
  }

  const call = (name: string, args: Record<string, unknown>) => inTurn(() => run(name, args));

  /** How a call went, for `say`: its name, and a fill's status or a report's kind and platform. */
  const outcome = (name: string, args: Record<string, unknown>, result: unknown): string => {
    if (name === "reenter_password" || name === "enter_pin") return `${name}: ${(result as { status?: string }).status}`;
    if (name !== "report") return name;
    const files = Array.isArray(args.files) ? args.files.length : 0;
    return `report ${String(args.kind)}${typeof args.platform === "string" ? ` ${args.platform}` : ""}${files ? ` (${files} file${files === 1 ? "" : "s"})` : ""}`;
  };

  const tools = [
    { name: "plan", description: "Today's plan (its tasks) and the round's settings (rehearse).", inputSchema: object({}) },
    { name: "open_page", description: `Open one of the round's pages by its name: ${pageNames.join(", ")}. No other address can be opened.`, inputSchema: object({ page: { type: "string", enum: pageNames } }, ["page"]) },
    {
      name: "read_page",
      description: "Read the tab: the nodes matching `query` (a word of their name, any case, or a role), or every node within the node `within` names. Each has a ref for click and type_text, and says `checked` for a box's state and `disabled` for a control that cannot be pressed. On a page with someone's conversations behind it, only dialogs, menus and buttons are given, and a query or within is required.",
      inputSchema: object({ query: { type: "string" }, within: { type: "string", description: "A ref from an earlier read: the dialog, say." } }),
    },
    { name: "click", description: "Click the node a ref of the last read names. Read again after: refs go stale.", inputSchema: object({ ref: { type: "string" } }, ["ref"]) },
    { name: "type_text", description: "Type text (a date) into the box a ref names, in place of what it holds. Never a password box.", inputSchema: object({ ref: { type: "string" }, text: { type: "string" } }, ["ref", "text"]) },
    { name: "reenter_password", description: "Meta's box asking for the password again: the bridge types the saved password into it and sends it. You never see it. It answers `accepted` once the page took it, or `stopped` with why (never call it again for that box).", inputSchema: object({}) },
    { name: "enter_pin", description: "Messenger's box asking for the PIN to restore encrypted chats (\"Enter your PIN to restore your chats\"): the bridge types the saved PIN into its code box and sends it. You never see it. It answers `accepted` once the dialog took it, or `stopped` with why (never call it again for that dialog).", inputSchema: object({}) },
    { name: "downloads", description: downloads.told.downloads, inputSchema: object({}) },
    { name: "rename_download", description: "Rename a download to the name its export is reported by (messages (1).zip to messages-1.zip, say).", inputSchema: object({ from: { type: "string" }, to: { type: "string" } }, ["from", "to"]) },
    {
      name: "report",
      description: `Write one event, as the playbook says: kind, platform and its fields (from, to, stop, until, detail); for a download, files: the names of every part${downloads.told.report}.`,
      inputSchema: object({ kind: { type: "string" }, platform: { type: "string" }, files: { type: "array", items: { type: "string" } } }, ["kind"]),
    },
    { name: "wait", description: "Wait up to 60 seconds. After a needs-user report it says how the captain is getting on, as `captain`: `still at it` (the page is theirs: wait again), `finished`, or `not finished` in time.", inputSchema: object({ seconds: { type: "number" } }, ["seconds"]) },
  ];

  async function answer(message: unknown): Promise<object | null> {
    if (typeof message !== "object" || message === null || Array.isArray(message)) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "a request is one JSON-RPC message: a batch is not taken" } };
    const { id, method, params: given } = message as { id?: unknown; method?: unknown; params?: unknown };
    if (id === undefined || id === null) return null;
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
    const params = (typeof given === "object" && given !== null ? given : {}) as Record<string, unknown>;
    switch (method) {
      case "initialize":
        return reply({ protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: options.name, version: "1" } });
      case "ping":
        return reply({});
      case "tools/list":
        return reply({ tools });
      case "tools/call": {
        const name = String(params.name);
        const args = typeof params.arguments === "object" && params.arguments !== null ? (params.arguments as Record<string, unknown>) : {};
        try {
          const result = await call(name, args);
          say(outcome(name, args, result));
          return reply({ content: [{ type: "text", text: JSON.stringify(result ?? {}) }], structuredContent: result ?? {} });
        } catch (error) {
          say(`${tools.some((tool) => tool.name === name) ? name : "a tool there is none of"}: refused`);
          return reply({ content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true });
        }
      }
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${String(method)}` } };
    }
  }

  return { tools, call, answer, tabTaken: () => tab };
}
