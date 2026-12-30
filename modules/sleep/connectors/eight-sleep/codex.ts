// Eight Sleep's connector, asked through the Codex CLI (`codex app-server`, JSON lines over its stdin and stdout) with
// the owner's ChatGPT sign-in, which the connector was added to in ChatGPT. Codex calls the connector's tool itself when
// told to (mcpServer/tool/call), so no model runs and none of the plan's allowance is used.
//
// The connector also holds tools that change the bed (its power, temperature, alarms and schedule), and Codex's own
// settings do not stop a direct call to one. What this file may call is therefore SLEEP_TOOLS alone, two reads, and `read`
// takes no other name; Codex runs read-only, in an empty folder, with the owner's own MCP servers and extras off, and
// every request it makes back is refused.
//
// Codex is started for one read and stopped after it: a read takes about five seconds, and none is due for minutes.

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Data, Deferred, Effect, type Scope, Stream } from "effect";
import { jsonLines } from "life-archive/sdk/connector.ts";
import { spawnScoped } from "life-archive/sdk/server.ts";

/** The connector's tools this archive may call, both read-only. */
export const SLEEP_TOOLS = { sessions: "eight_sleep.get_sleep_sessions", days: "eight_sleep.get_sleep_days" } as const;

/** A range of days to read, each YYYY-MM-DD, both included. */
export interface Window {
  from: string;
  to: string;
}

/** The owner has to sign in again before anything can be read: to Codex, or to Eight Sleep in ChatGPT. */
export class SignedOut extends Data.TaggedError("SignedOut")<{ readonly message: string }> {}
/** A read that failed for any other reason. */
export class ReadFailed extends Data.TaggedError("ReadFailed")<{ readonly message: string }> {}

/** One read of one tool: its answer as the connector gave it. */
export type Read = (tool: keyof typeof SLEEP_TOOLS, window: Window) => Effect.Effect<Record<string, unknown>, SignedOut | ReadFailed>;

/** The command that signs Codex in where the archive reads it: its home, when it is not Codex's own (the core sets it for an archive on a locked volume). */
const LOGIN = process.env.CODEX_HOME ? `CODEX_HOME='${process.env.CODEX_HOME.replaceAll("'", "'\\''")}' codex login` : "codex login";
export const NOT_INSTALLED = `Codex is not installed: install the Codex CLI, then run ${LOGIN}`;
export const NOT_SIGNED_IN = `Codex is not signed in with ChatGPT: run ${LOGIN}`;
export const RECONNECT = "reconnect needed: connect Eight Sleep again in ChatGPT's settings, under Apps";

/** Codex's name for the server that holds every connector added in ChatGPT. */
const CONNECTORS = "codex_apps";
const CLIENT = "life-archive";
const SETTINGS = ["-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-c", 'web_search="disabled"', "-c", "notify=[]"];
const FEATURES_OFF = ["plugins", "hooks", "browser_use", "computer_use", "in_app_browser", "image_generation", "multi_agent", "goals", "tool_suggest"];
/** How long Codex has to start and answer one set of reads; they take about five seconds. */
const TIMEOUT_MS = 90_000;

/** Whether the connector's words for what went wrong are about the sign-in: it documents no code for one, so its words are read. */
const aboutSignIn = (words: string): boolean => /unauthori[sz]ed|unauthenticated|not authenticated|authentication|reauth|forbidden|log ?in|sign(ed)?[ -]?(in|out)|token (has )?expired|\b40[13]\b/i.test(words);

interface Message {
  id?: number;
  method?: string;
  result?: unknown;
  error?: { message?: string };
}

/** A tool's answer, as MCP gives it. */
interface ToolAnswer {
  isError?: boolean;
  content?: Array<{ text?: string }>;
  structuredContent?: Record<string, unknown> | null;
}

/** The tool's answer as its data, or why there is none. */
export function answerOf(tool: string, answer: ToolAnswer | null): Effect.Effect<Record<string, unknown>, SignedOut | ReadFailed> {
  const data = answer?.structuredContent;
  if (answer && data && !answer.isError && data.error === undefined && data.error_code === undefined) return Effect.succeed(data);
  const words = [data?.error_code, data?.error, answer?.content?.find((part) => typeof part.text === "string")?.text].filter((word) => typeof word === "string" && word !== "").join(": ");
  if (aboutSignIn(words)) return Effect.fail(new SignedOut({ message: RECONNECT }));
  return Effect.fail(new ReadFailed({ message: `Eight Sleep's connector did not answer ${tool}${words ? ` (${words.slice(0, 200)})` : ""}` }));
}

/** Starts Codex for as long as the scope lasts, signed in and with one thread to call tools in: the read it answers with. */
const open = (command: readonly string[], workDir: string): Effect.Effect<Read, SignedOut | ReadFailed, Scope.Scope> =>
  Effect.gen(function* () {
    yield* Effect.tryPromise({ try: () => mkdir(workDir, { recursive: true }), catch: (error) => new ReadFailed({ message: (error as Error).message }) });
    const { child, exited } = yield* spawnScoped(() =>
      spawn(command[0], [...command.slice(1), "app-server", ...SETTINGS, ...FEATURES_OFF.flatMap((feature) => ["--disable", feature])], { cwd: workDir, stdio: ["pipe", "pipe", "pipe"] }),
    );
    let stderr = "";
    let notStarted: string | null = null;
    child.stderr.on("data", (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-4000)));
    child.stdin.on("error", () => {}); // It stopped: how it exited says why.
    child.once("error", (error: NodeJS.ErrnoException) => (notStarted ??= error.code === "ENOENT" ? NOT_INSTALLED : `Codex could not start (${error.message})`));
    const stopped = exited.pipe(
      Effect.flatMap(({ code, signal }) => Effect.fail(new ReadFailed({ message: notStarted ?? `Codex stopped (${stderr.trim().split("\n").at(-1) || (signal ?? `exit code ${code}`)})` }))),
    );

    const waiting = new Map<number, Deferred.Deferred<unknown, ReadFailed>>();
    let nextId = 1;
    const send = (message: object) => void (child.stdin.writable && child.stdin.write(`${JSON.stringify(message)}\n`));
    const request = (method: string, params: object) =>
      Effect.suspend(() => {
        const id = nextId++;
        const answer = Deferred.makeUnsafe<unknown, ReadFailed>();
        waiting.set(id, answer);
        send({ id, method, params });
        return Deferred.await(answer).pipe(Effect.raceFirst(stopped));
      });
    const take = (line: string) => {
      let message: Message;
      try {
        message = JSON.parse(line) as Message;
      } catch {
        return;
      }
      if (message.id === undefined) return;
      if (message.method !== undefined) return send({ id: message.id, error: { code: -32601, message: `${CLIENT} answers no requests` } });
      const answer = waiting.get(message.id);
      waiting.delete(message.id);
      if (answer) Deferred.doneUnsafe(answer, message.error ? Effect.fail(new ReadFailed({ message: `Codex answered with an error: ${message.error.message ?? "no words"}` })) : Effect.succeed(message.result));
    };
    yield* Stream.fromAsyncIterable(jsonLines(child.stdout), () => null).pipe(
      Stream.runForEach((line) => Effect.sync(() => take(line))),
      Effect.ignore,
      Effect.forkScoped,
    );

    yield* request("initialize", { clientInfo: { name: CLIENT, title: CLIENT, version: "1" }, capabilities: { experimentalApi: true, requestAttestation: false } });
    send({ method: "initialized" });
    const { account } = (yield* request("account/read", {})) as { account: { type: string } | null };
    if (account?.type !== "chatgpt") return yield* new SignedOut({ message: NOT_SIGNED_IN });
    // Named from Codex's own reading of its config: switching off a server it does not name is an entry it refuses.
    const { config } = (yield* request("config/read", { cwd: workDir })) as { config: { mcp_servers?: Record<string, unknown> } };
    const { thread } = (yield* request("thread/start", {
      cwd: workDir,
      sandbox: "read-only",
      approvalPolicy: "never",
      ephemeral: true,
      config: Object.fromEntries(Object.keys(config.mcp_servers ?? {}).map((name) => [`mcp_servers.${name}.enabled`, false])),
    })) as { thread: { id: string } };
    return (tool, window) =>
      request("mcpServer/tool/call", { server: CONNECTORS, threadId: thread.id, tool: SLEEP_TOOLS[tool], arguments: { from: window.from, to: window.to } }).pipe(
        Effect.flatMap((answer) => answerOf(tool, answer as ToolAnswer | null)),
      );
  });

/** Where reads are done: `work` with a `read`, Codex running only while it does. */
export type Reads = <A, E>(work: (read: Read) => Effect.Effect<A, E>) => Effect.Effect<A, E | SignedOut | ReadFailed>;

/** The reads through the `codex` on this computer (`command` and `workDir` are the tests'). */
export const codexReads = ({ command = ["codex"], workDir = join(tmpdir(), "life-archive-eight-sleep") }: { command?: readonly string[]; workDir?: string } = {}): Reads =>
  (work) =>
    Effect.scoped(Effect.flatMap(open(command, workDir), work)).pipe(
      Effect.timeoutOrElse({ duration: TIMEOUT_MS, orElse: () => Effect.fail(new ReadFailed({ message: `Codex took more than ${TIMEOUT_MS / 1000} s to answer` })) }),
    );
