// The night command's push to the public repository (night.ts): one commit holding exactly the tree that was checked, on
// top of the last public one, pushed to the main branch of the remote named `public`. It is made with git commit-tree, so
// nothing of this repository but that tree is in it: no message, author, date or history of the private one.
//
// The first has no parent and is asked for as the first: an empty public repository is refused otherwise, so no night
// starts one by itself, and one with a main is refused as the first, unless that main is this very first commit already.
//
// Its words say only the day, in UTC, and its author is no one's address: a commit's own time zone would say where its
// owner lives. It is never forced, and a public main whose last commit is by anyone but that author is refused, as
// that is another repository, or something else was pushed there by accident. The author is no proof: anyone who may push
// there can write it.

import { Data, Effect } from "effect";
import { run } from "../../server/childProcess.ts";

/** The remote the public repository is, and its branch. */
export const PUBLIC_REMOTE = "public";
const PUBLIC_BRANCH = "refs/heads/main";

/** Who each public commit is by: an address no one can hold (RFC 2606's .invalid), which the next push looks for. */
export const PUBLIC_AUTHOR = { name: "life-archive", email: "night@life-archive.invalid" } as const;

/** What the push came to: the public main already held this tree, or the commit was added. */
export interface PublicPush {
  readonly did: "held" | "added";
  readonly commit: string;
}

/** Where a push goes (the remote `public` unless an address is given), the private key it signs in with, and whether it is the first. */
export interface PushOptions {
  readonly to?: string;
  readonly key?: string;
  readonly first?: boolean;
}

const git = (root: string, args: readonly string[], env: NodeJS.ProcessEnv = {}) => run("git", ["--no-replace-objects", "-C", root, ...args], { env: { ...process.env, ...env } }).pipe(Effect.map(({ stdout }) => stdout.trim()));

/** The environment of a git command that reaches the public repository. */
const reach = (key?: string): NodeJS.ProcessEnv => ({ GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: pushSsh(key) });

/** Whether the repository at `root` has a public one to push to. */
export const hasPublic = (root: string) => git(root, ["remote"]).pipe(Effect.map((remotes) => remotes.split("\n").includes(PUBLIC_REMOTE)));

/**
 * The ssh command a push runs, which never waits for an answer. A key is named by -o, not -i: ssh passes over an -i file
 * that is missing and tries the owner's own keys, which reach more than the public repository.
 */
export function pushSsh(key?: string): string {
  const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
  return ["ssh -o BatchMode=yes -o ConnectTimeout=30", ...(key === undefined ? [] : ["-F /dev/null -o IdentitiesOnly=yes -o IdentityAgent=none -o", quoted(`IdentityFile="${key}"`)])].join(" ");
}

/**
 * Why nothing may be pushed, or null. git can read a remote at one address and push it to others (pushurl,
 * pushInsteadOf), and what is read here decides what is pushed; and only ssh is held to `key`.
 */
const destinationProblem = (root: string, { to, key }: PushOptions) =>
  Effect.gen(function* () {
    if (to !== undefined && !/[/:]/.test(to)) return `${to} is no address: the first push goes to an address, not a remote's name`;
    const reads = yield* git(root, ["ls-remote", "--get-url", to ?? PUBLIC_REMOTE]);
    const pushesApart =
      to === undefined
        ? (yield* git(root, ["remote", "get-url", "--push", "--all", PUBLIC_REMOTE])) !== reads
        : // git answers get-url for a saved remote alone. It exits 1 when no setting matches.
          (yield* git(root, ["config", "--get-regexp", "^url\\..*\\.pushinsteadof$"]).pipe(Effect.catchIf((failed) => failed.code === 1, () => Effect.succeed(""))))
            .split("\n")
            .some((line) => line !== "" && to.startsWith(line.slice(line.toLowerCase().indexOf(".pushinsteadof ") + ".pushinsteadof ".length)));
    if (pushesApart) return "git would not read and push the public repository at one and the same address (look at its url, pushurl and pushInsteadOf settings)";
    if (key !== undefined && !/^(ssh:\/\/|[^/:]+@[^/:]+:)/.test(reads)) return "a key is named for the public repository, and its address is not an ssh one, so the key would not be what signs in";
    return null;
  });

/** A push that failed with no answer since from the public repository, which may hold the commit. */
export class PushCutShort extends Data.TaggedError("PushCutShort")<{ readonly message: string }> {}

/** The commit the public main is at now, or "" when there is none. */
const publicTip = (root: string, { to = PUBLIC_REMOTE, key }: PushOptions) => git(root, ["ls-remote", to, PUBLIC_BRANCH], reach(key)).pipe(Effect.map((refs) => refs.split(/\s/)[0] ?? ""));

/** The last public commit, fetched, or null when the public main has none; fails when its author is not PUBLIC_AUTHOR. */
const lastPublic = (root: string, options: PushOptions) =>
  Effect.gen(function* () {
    const tip = yield* publicTip(root, options);
    if (tip === "") return null;
    yield* git(root, ["fetch", "--quiet", "--no-tags", options.to ?? PUBLIC_REMOTE, PUBLIC_BRANCH], reach(options.key));
    if ((yield* git(root, ["log", "-1", "--format=%ae", tip])) !== PUBLIC_AUTHOR.email) {
      return yield* Effect.fail(new Error(`the last commit of the public main is not by this command's author, so it is another repository or something else was pushed there: look at it before anything is added`));
    }
    return tip;
  });

/** Adds the tree of `commit` to the public main as one commit of the day `now` is, unless its last commit already holds that tree (see the top). */
export const pushPublic = (root: string, commit: string, now: Date, options: PushOptions = {}): Effect.Effect<PublicPush, Error> =>
  Effect.gen(function* () {
    const problem = yield* destinationProblem(root, options);
    if (problem) return yield* Effect.fail(new Error(problem));
    const tree = yield* git(root, ["rev-parse", `${commit}^{tree}`]);
    const parent = yield* lastPublic(root, options);
    if (parent === null && !options.first) return yield* Effect.fail(new Error("the public repository has no commit yet, and its owner makes its first push, once (docs/publishing-each-night.md)"));
    const held = parent !== null && (yield* git(root, ["rev-parse", `${parent}^{tree}`])) === tree;
    if (parent !== null && options.first && !(held && (yield* git(root, ["log", "-1", "--format=%P", parent])) === "")) {
      return yield* Effect.fail(new Error("the public repository has a main already, and it is not this first commit"));
    }
    if (parent !== null && held) return { did: "held", commit: parent };
    const day = now.toISOString().slice(0, 10);
    const date = `${day}T00:00:00+0000`;
    const added = yield* git(root, ["commit-tree", tree, ...(parent === null ? [] : ["-p", parent]), "-m", `Life archive, ${day}`], {
      GIT_AUTHOR_NAME: PUBLIC_AUTHOR.name,
      GIT_AUTHOR_EMAIL: PUBLIC_AUTHOR.email,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: PUBLIC_AUTHOR.name,
      GIT_COMMITTER_EMAIL: PUBLIC_AUTHOR.email,
      GIT_COMMITTER_DATE: date,
    });
    // A push cut off after the other end took it fails here too, so where the public main is now says whether it went.
    // --no-follow-tags: with push.followTags set, git would send every annotated tag on a public commit, message and tagger too.
    yield* git(root, ["push", "--quiet", "--no-follow-tags", options.to ?? PUBLIC_REMOTE, `${added}:${PUBLIC_BRANCH}`], reach(options.key)).pipe(
      Effect.catch((error) =>
        publicTip(root, options).pipe(
          Effect.mapError(() => new PushCutShort({ message: `${error.message}; it may have arrived all the same: look at the public repository` })),
          Effect.flatMap((tip) => (tip === added ? Effect.void : Effect.fail(error))),
        ),
      ),
    );
    return { did: "added", commit: added };
  });
