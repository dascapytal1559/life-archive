// The vault's commands (cli.ts; docs/site-host.md's "The vault"), on this machine's half (vault.ts):
//
//   save-login <site>     the owner, in his own terminal alone: shows where the login will be typed (its rule, the
//                         settings' siteHost.logins) and the fingerprint of the bridge key it is sealed to (the site
//                         host's, or this machine's own when its rule names the "local" bridge), asks for
//                         the username (shown) and the secret (pasted, not shown), empties the clipboard after reading
//                         it, and seals and keeps it; a key that changed since the first save is said, and asked about
//   remove-login <site>   the owner, in his own terminal: the login taken away
//   logins                each login: its kind, where it is typed, the jobs it is handed to, saved, last used, uses
//   login-log             the trail, and whether its chain holds
//   sign-in <site>        a first sign-in: the site's sign-in page opened where its rule's bridge is (the export
//                         browser on this machine, or a signed-in session on the site host) and signed in to through
//                         the vault's door (signInDoor.ts): how it ended, what was typed and, at a stop, what the page
//                         showed. A stop that is the owner's to finish (a code) leaves the export browser's window open
//                         on it and waits for him. With --look, a rehearsal: what the page asks, with no login handed
//                         over and nothing typed
//
// No secret is ever printed, passed in an argument or the environment, or written but sealed.

import { spawnSync } from "node:child_process";
import { Effect } from "effect";
import { run } from "../childProcess.ts";
import { archiveFolder } from "../dataHome.ts";
import { endpointOf, exportBrowser } from "../exportBrowser/browser.ts";
import { takeExportBrowser } from "../exportBrowser/hold.ts";
import { notifierLayer } from "../notifier/notifier.ts";
import { settings } from "../settings.ts";
import { siteSession, sshArgs } from "./session.ts";
import { Tab } from "./remote/browser.ts";
import { type Look, lookFor, type SignInOptions } from "./remote/signIn.ts";
import { answerWords, lookShows, policyOf, signInOnThisMachine } from "./signInDoor.ts";
import { listLogins, localBridgeKey, type LoginRule, pinKey, pinnedKey, readTrail, removeLogin, ruleOf, saveLogin, typedWords, VaultRefused } from "./vault.ts";

/** How long a sign-in that stopped at something only its owner can give waits for him to give it in the export browser's window, before the browser is quit. */
const OWNER_WAIT_MS = 10 * 60_000;
/** How long each look at the page takes while it waits for him. */
const OWNER_LOOK_MS = 3000;

const say = (line: string) => Effect.sync(() => console.log(line));

/** The signed-in key's alias, from the settings. */
const signedInHost = (): string => {
  const host = settings().siteHost.signedIn;
  if (!host) throw new VaultRefused({ message: "no signed-in set is named: settings.json's siteHost.signedIn" });
  return host;
};

/** Refused unless this is the owner's own terminal: an agent's run has none. */
const inATerminal = (what: string) =>
  process.stdin.isTTY && process.stdout.isTTY ? Effect.void : Effect.fail(new VaultRefused({ message: `${what} is the owner's own, in his own terminal: it reads from a terminal, and none is here` }));

/** A site's rule, or the vault's refusal as a failure. */
const theRule = (site: string) => Effect.try({ try: () => ruleOf(site), catch: (error) => (error instanceof VaultRefused ? error : new VaultRefused({ message: String(error) })) });

/** The signed-in alias, or the vault's refusal as a failure. */
const theHost = Effect.try({ try: () => signedInHost(), catch: (error) => error as VaultRefused });

/** A line typed, shown as it is typed. */
const ask = (question: string): Promise<string> =>
  new Promise((done) => {
    process.stdout.write(question);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    process.stdin.once("data", (chunk: string) => {
      process.stdin.pause();
      done(chunk.replace(/\r?\n$/, ""));
    });
  });

/** A line typed or pasted, not shown: the terminal in raw mode, each key read here, Backspace taken, Ctrl-C an end. */
const askHidden = (question: string): Promise<string> =>
  new Promise((done, fail) => {
    process.stdout.write(question);
    let said = "";
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          stop();
          process.stdout.write("\n");
          return done(said);
        }
        if (char === "\u0003") {
          stop();
          process.stdout.write("\n");
          return fail(new VaultRefused({ message: "stopped: nothing saved" }));
        }
        if (char === "\u007f" || char === "\b") said = said.slice(0, -1);
        else if (char >= " ") said += char;
      }
    };
    const stop = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };
    process.stdin.on("data", onData);
  });

/** The clipboard emptied, where this machine has one this can reach (macOS's pbcopy; a Linux desktop's wl-copy or xclip). */
function clearClipboard(): boolean {
  const tries: Array<[string, string[]]> = process.platform === "darwin" ? [["pbcopy", []]] : [["wl-copy", ["--clear"]], ["xclip", ["-selection", "clipboard", "/dev/null"]]];
  return tries.some(([program, args]) => spawnSync(program, args, { input: "", stdio: ["pipe", "ignore", "ignore"] }).status === 0);
}

/** The bridge key's public half, asked of the signed-in gate. */
const bridgeKey = Effect.flatMap(theHost, (host) => run("ssh", [...sshArgs(host), "vault key"])).pipe(Effect.map((done) => done.stdout));

export const saveLoginCommand = (site: string) =>
  Effect.gen(function* () {
    yield* inATerminal("save-login");
    const dataDir = archiveFolder();
    const rule = yield* theRule(site);
    const local = rule.bridge === "local" ? yield* Effect.try({ try: () => localBridgeKey(), catch: (error) => (error instanceof VaultRefused ? error : new VaultRefused({ message: String(error) })) }) : null;
    const publicKey = local ? local.publicKey : yield* bridgeKey;
    const pinned = yield* Effect.promise(() => pinnedKey(dataDir, publicKey, rule.bridge));
    yield* say(local
      ? `${site}: a ${rule.kind}, sealed to this machine's own bridge key ${pinned.fingerprint}${local.made ? " (made now)" : ""}, which a bridge on this machine opens it with`
      : `${site}: a ${rule.kind}, sealed to the site host's bridge key ${pinned.fingerprint}${pinned.first ? " (first seen now: compare it with the one the deploy printed)" : ""}`);
    yield* say(`It will be typed only on ${rule.origins.join(", ")}${rule.pages.length ? `, on pages matching ${rule.pages.join(" or ")}` : ", any page"}${rule.dialog ? `, into the dialog named like ${rule.dialog}` : ""}.`);
    yield* say(`It is handed, with nobody asked, to ${rule.jobs.length ? rule.jobs.join(", ") : "no job"} (and sign-in), at most ${rule.dailyLimit} times a day.`);
    if (pinned.changedFrom) {
      yield* say(`THE BRIDGE KEY CHANGED: it was ${pinned.changedFrom}. Only if ${local ? "this machine's key was made again" : "the site host was rebuilt"} is this right; otherwise stop.`);
      if ((yield* Effect.promise(() => ask("Seal to the new key? Type yes: "))) !== "yes") return yield* new VaultRefused({ message: "stopped: nothing saved" });
    } else if (!/^y(es)?$/i.test(yield* Effect.promise(() => ask("Go on? [y/N] ")))) return yield* new VaultRefused({ message: "stopped: nothing saved" });
    const username = rule.kind === "password" ? (yield* Effect.promise(() => ask("Username (blank when the site asks for none): "))).trim() || null : null;
    const secret = yield* Effect.tryPromise({ try: () => askHidden(`Paste the ${rule.kind === "pin" ? "PIN" : "password"} (not shown): `), catch: (error) => error as VaultRefused });
    const cleared = clearClipboard();
    if (!secret) return yield* new VaultRefused({ message: "nothing was pasted: nothing saved" });
    yield* saveLogin(dataDir, site, { username, secret }, publicKey);
    if (pinned.first || pinned.changedFrom) yield* Effect.promise(() => pinKey(dataDir, publicKey, rule.bridge));
    yield* say(`${site}: sealed and kept.${cleared ? " The clipboard is empty." : " Empty the clipboard yourself: none could be reached here."}`);
  });

export const removeLoginCommand = (site: string) =>
  Effect.gen(function* () {
    yield* inATerminal("remove-login");
    if (!/^y(es)?$/i.test(yield* Effect.promise(() => ask(`Take ${site}'s login away? Its jobs then cannot sign in to it. [y/N] `)))) return;
    yield* say((yield* removeLogin(archiveFolder(), site)) ? `${site}: taken away.` : `${site}: there was no login.`);
  });

export const loginsCommand = Effect.gen(function* () {
  const all = yield* Effect.promise(() => listLogins(archiveFolder()));
  if (all.length === 0) return yield* say("No logins: the settings name none (siteHost.logins), and none is saved.");
  for (const one of all) {
    const rule = one.rule;
    yield* say(`${one.site}: ${rule ? `${rule.kind}, typed on ${rule.origins.join(", ")}${rule.pages.length ? `, on pages matching ${rule.pages.join(" or ")}` : ", any page"}${rule.dialog ? ` in the dialog ${rule.dialog}` : ""}; handed to ${rule.jobs.join(", ") || "no job"} on standing approval, at most ${rule.dailyLimit} a day` : "no rule in the settings: handed to no job"}`);
    yield* say(`  ${one.saved ? `saved ${one.saved}` : "not saved"}; last typed ${one.lastUsed ?? "never"}; handed over ${one.handed30} times in 30 days`);
  }
});

export const loginLogCommand = Effect.gen(function* () {
  const { lines, broken } = yield* Effect.promise(() => readTrail(archiveFolder()));
  for (const line of lines) {
    yield* say(
      `${line.at}  ${line.event} ${line.site}${line.job ? ` for ${line.job}` : ""}${line.via ? ` (${line.via})` : ""}${line.page ? ` on ${line.page}` : ""}${line.after ? `, then ${line.after}` : ""}` +
        `${line.typed ? `, typed ${typedWords(line.typed)}` : ""}${line.boxRemained ? ", box still there after (cleared)" : ""}${line.why ? `: ${line.why}` : ""}${line.shows ? ` | the page showed: ${line.shows}` : ""}`,
    );
  }
  yield* say(broken === null ? `${lines.length} lines; the chain holds.` : `THE CHAIN BREAKS AT LINE ${broken}: the trail was changed there.`);
});

const refusal = (error: unknown) => new VaultRefused({ message: error instanceof Error ? error.message : String(error) });

/** What a look found, in words for a person. */
const lookWords = (site: string, looked: Look): string =>
  looked.ready
    ? `${site}: the page${looked.page ? ` at ${looked.page}` : ""} asks for a ${looked.asks === "code" ? "PIN" : looked.asks} (${looked.why}): a sign-in would type here. It shows: ${lookShows(looked)}.`
    : `${site}: a sign-in would type nothing here${looked.page ? ` (${looked.page})` : ""}: ${looked.why}. It shows: ${lookShows(looked)}.`;

/**
 * Whether the page asks nothing more of the owner, by a look at it: it asks nothing, the tab has left where the login is
 * typed, or it asks for a username on a page that is none of those the sign-in went through (`signInPages`: those it
 * typed on and the one it stopped at): a signed-in page's own email or contact box, as the sign-in loop takes one. A
 * tab sent back to where the username was typed still asks.
 */
const askedNoMore = (now: Look, signInPages: ReadonlySet<string>): boolean =>
  !now.owners && ((!now.ready && (now.asks === "nothing" || now.elsewhere === true)) || (now.asks === "username" && now.page !== null && !signInPages.has(now.page)));

/**
 * What only the owner can give (a code), waited for: the export browser's window put in front of him on the page that
 * asks, and the page looked at until it asks nothing more or OWNER_WAIT_MS have passed. The command holds the browser
 * meanwhile, so no job takes it from under him. Whether the page stopped asking.
 */
const finishedByHand = (tab: Tab, rule: LoginRule, site: string, signInPages: ReadonlySet<string>) =>
  Effect.tryPromise({
    try: async () => {
      await tab.show();
      console.log(`${site}: that is yours to give. The export browser's window is open on it: give it there. This waits up to ${OWNER_WAIT_MS / 60_000} minutes, then quits the browser.`);
      const { sealed, want } = lookFor(policyOf(rule));
      const until = Date.now() + OWNER_WAIT_MS;
      while (Date.now() < until) {
        const now = await tab.asks(sealed, want, { firstMs: OWNER_LOOK_MS });
        if (askedNoMore(now, signInPages)) {
          console.log(`${site}: the page asks nothing more${now.page ? `, at ${now.page}` : ""}.`);
          return true;
        }
        await new Promise((done) => setTimeout(done, OWNER_LOOK_MS));
      }
      console.log(`${site}: the page still asks after ${OWNER_WAIT_MS / 60_000} minutes.`);
      return false;
    },
    catch: refusal,
  });

export const signInCommand = (site: string, lookOnly = false) =>
  Effect.gen(function* () {
    const rule = yield* theRule(site);
    if (!rule.signIn) return yield* new VaultRefused({ message: `${site}'s rule names no sign-in page (siteHost.logins.${site}.signIn)` });
    const signInPage = rule.signIn;
    if (rule.bridge === "local") {
      const dataDir = archiveFolder();
      const browser = exportBrowser(dataDir);
      yield* takeExportBrowser(browser, { job: `${site} sign-in`, waitSeconds: 0, log: (line) => console.log(line) });
      const tab = yield* Effect.acquireRelease(Effect.tryPromise({ try: () => Tab.local(endpointOf(browser), browser.downloads), catch: refusal }), (taken) => Effect.sync(() => taken.detach()));
      const opened = yield* Effect.tryPromise({ try: () => tab.navigate(signInPage), catch: refusal });
      if (opened.refusal) return yield* new VaultRefused({ message: `the sign-in page would not open: ${opened.refusal}` });
      // A sign-in page its owner named shows nothing but the sign-in: a stop reads its alerts anywhere in it.
      const options: SignInOptions = { alerts: "page", say: (line) => console.log(`  ${line}`) };
      if (lookOnly) {
        const { sealed, want } = lookFor(policyOf(rule));
        return yield* say(lookWords(site, yield* Effect.tryPromise({ try: () => tab.asks(sealed, want, options), catch: refusal })));
      }
      const answer = yield* signInOnThisMachine(tab, { dataDir, site, job: "sign-in", via: "sign-in" }, options);
      yield* say(answerWords(site, answer));
      if (answer.status === "accepted") return;
      const signInPages = new Set([...answer.typedOn, answer.after ?? answer.page].filter((page): page is string => page !== null));
      if (answer.owners && (yield* finishedByHand(tab, rule, site, signInPages))) return;
      return yield* new VaultRefused({ message: `${site}'s sign-in stopped` });
    }
    const session = yield* siteSession(yield* theHost);
    const browser = yield* session.browser(1280, 900);
    const opened = yield* browser.navigate(signInPage);
    if (opened.refusal) return yield* new VaultRefused({ message: `the sign-in page would not open: ${opened.refusal}` });
    if (lookOnly) return yield* say(lookWords(site, yield* browser.asks(site, "page")));
    const answer = yield* browser.login(site, "sign-in", "page");
    yield* say(answerWords(site, answer));
    if (answer.status === "accepted") return;
    if (answer.owners) yield* say(`${site}: that is yours to give, in the signed-in browser's view, which stays open on it (docs/site-host.md's "The signed-in set").`);
    return yield* new VaultRefused({ message: `${site}'s sign-in stopped` });
  }).pipe(Effect.scoped, Effect.provide(notifierLayer(() => {}, "Life archive vault")));
