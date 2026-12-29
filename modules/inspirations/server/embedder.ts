// The map's embeddings, as a service its routes and its work share (module.ts's `services`): text in, unit vectors out,
// from the model on this Mac (embeddingModel.ts), nothing sent anywhere.
//
// EmbedProcess is the model's process held by the service (a self-contained native helper, docs/effect.md): started
// on the first request (the model loads in about a second once downloaded), kept while requests come, and let go after
// IDLE_MS with none, since it holds well over a gigabyte; stopped as the service's scope closes (the server stopping),
// every request still waiting answered with why. A process that will not start (no network for the first download, say)
// is not tried again for RETRY_MS, each request meanwhile answered with why, so the map can say it.
//
// Tests give a made-up Embedder (testing.ts's wordsEmbedder), or EmbedProcess a stand-in command.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Context, Effect, Layer } from "effect";
import { UnavailableError } from "life-archive/sdk/server.ts";
import { EMBEDDING_NAME, embeddingsOff, type EmbedKind } from "./embeddingModel.ts";

export interface EmbedderApi {
  /** The model, as a vector records it. */
  readonly model: string;
  /** Why it cannot embed now, or null when it can (as far as it knows). */
  readonly unavailable: () => string | null;
  /** Each text's vector, length 1, in order: a document's (an item's words) or a query's (a feeling search). */
  readonly embed: (texts: readonly string[], kind: EmbedKind) => Effect.Effect<Float32Array[], UnavailableError>;
}

export class Embedder extends Context.Service<Embedder, EmbedderApi>()("life-archive/inspirations/Embedder") {}

/** How long the model's process is kept with nothing asked of it. */
export const IDLE_MS = 5 * 60_000;
/** How long a process that would not start is not tried again. */
export const RETRY_MS = 10 * 60_000;
/** How long the model may take to load: the first time, it is downloaded (about 300 MB). */
const START_MS = 15 * 60_000;
/** How long one request may take. */
const REQUEST_MS = 2 * 60_000;
/** How long the process is given to exit after its stdin closes, before SIGKILL. */
const STOP_GRACE_MS = 3000;

export const EMBEDDINGS_OFF = "the map's embeddings are switched off (LIFE_ARCHIVE_EMBEDDINGS=off)";

export interface EmbedProcessOptions {
  /** The program and its arguments; the model's own process (embedProcess.ts) on this Node unless given. */
  command?: readonly string[];
  idleMs?: number;
  retryMs?: number;
  startMs?: number;
  requestMs?: number;
  log?: (line: string) => void;
  now?: () => number;
}

type Waiting = { resolve: (vectors: Float32Array[]) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

/** One process of the model: its loading, its exit, and the requests waiting on it. */
interface Run {
  readonly child: ChildProcessWithoutNullStreams;
  readonly ready: Promise<void>;
  readonly exited: Promise<void>;
  readonly waiting: Map<number, Waiting>;
}

/** The model's process, started when asked and let go when idle (see the top). */
export class EmbedProcess {
  private run: Run | null = null;
  private nextId = 1;
  private idle: NodeJS.Timeout | null = null;
  private failure: { why: string; at: number } | null = null;
  private closed = false;
  private readonly options: EmbedProcessOptions;

  constructor(options: EmbedProcessOptions = {}) {
    this.options = options;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  /** Why it would not start, while it is not to be tried again; else null. */
  unavailable(): string | null {
    if (this.closed) return "the map's embeddings are stopped";
    if (this.failure && this.now() - this.failure.at < (this.options.retryMs ?? RETRY_MS)) return this.failure.why;
    return null;
  }

  /** Whether its process is running now. */
  running(): boolean {
    return this.run !== null;
  }

  async embed(texts: readonly string[], kind: EmbedKind): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    const why = this.unavailable();
    if (why) throw new UnavailableError(why);
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const run = this.start();
    try {
      await run.ready;
      const id = this.nextId++;
      const requestMs = this.options.requestMs ?? REQUEST_MS;
      return await new Promise<Float32Array[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          run.waiting.delete(id);
          reject(new UnavailableError(`the embeddings model took more than ${Math.round(requestMs / 1000)} s`));
          run.child.kill("SIGKILL");
        }, requestMs);
        run.waiting.set(id, { resolve, reject, timer });
        run.child.stdin.write(`${JSON.stringify({ id, kind, texts })}\n`);
      });
    } finally {
      this.restIfIdle();
    }
  }

  /** The running process, or one started now: its `ready` resolves once the model has loaded. */
  private start(): Run {
    if (this.run) return this.run;
    const [program, ...args] = this.options.command ?? [process.execPath, "--no-warnings", fileURLToPath(new URL("./embedProcess.ts", import.meta.url))];
    const child = spawn(program!, args, { stdio: ["pipe", "pipe", "pipe"] });
    const waiting = new Map<number, Waiting>();
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-1500)));
    let loaded!: () => void;
    let failed!: (error: Error) => void;
    const loading = new Promise<void>((resolve, reject) => ([loaded, failed] = [resolve, reject]));
    loading.catch(() => {});
    const startTimer = setTimeout(() => {
      failed(new UnavailableError(`the embeddings model did not load within ${Math.round((this.options.startMs ?? START_MS) / 60_000)} min`));
      child.kill("SIGKILL");
    }, this.options.startMs ?? START_MS);
    createInterface({ input: child.stdout }).on("line", (line) => {
      let message: { ready?: boolean; id?: number; vectors?: string[]; error?: string };
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.ready) {
        clearTimeout(startTimer);
        this.options.log?.(`the embeddings model is loaded (${EMBEDDING_NAME})`);
        return loaded();
      }
      const one = message.id === undefined ? undefined : waiting.get(message.id);
      if (!one) return;
      waiting.delete(message.id!);
      clearTimeout(one.timer);
      if (message.error !== undefined || !Array.isArray(message.vectors)) one.reject(new UnavailableError(`the embeddings model could not embed: ${message.error ?? "no vectors"}`));
      else one.resolve(message.vectors.map((b64) => { const bytes = Buffer.from(b64, "base64"); return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); }));
    });
    let run!: Run;
    const exited = new Promise<void>((resolve) => {
      const ended = (why: string) => {
        clearTimeout(startTimer);
        if (this.run === run) this.run = null;
        const error = new UnavailableError(why);
        failed(error);
        for (const [id, one] of waiting) {
          clearTimeout(one.timer);
          one.reject(error);
          waiting.delete(id);
        }
        resolve();
      };
      child.once("error", (error) => ended(`the embeddings model could not start: ${error.message}`));
      child.stdin.on("error", (error) => ended(`the embeddings model could not be asked: ${error.message}`));
      child.once("close", (code, signal) => ended(`the embeddings model stopped (${signal ?? `exit ${code}`})${stderr.trim() ? `: ${stderr.trim().split("\n").slice(-3).join(" ")}` : ""}`));
    });
    const ready = loading.catch((error: Error) => {
      // Never started: not tried again for a while, so a pass every few seconds does not start it each time.
      this.failure = { why: error.message, at: this.now() };
      this.options.log?.(error.message);
      throw error;
    });
    run = { child, ready, exited, waiting };
    this.run = run;
    return run;
  }

  /** With nothing waiting, lets the process go after the idle time. */
  private restIfIdle(): void {
    if (!this.run || this.run.waiting.size > 0 || this.closed) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => void this.stop(), this.options.idleMs ?? IDLE_MS);
    this.idle.unref();
  }

  /** Stops the process, if running, so the next request starts another: its stdin closed, SIGKILL after a grace; resolves once it has exited. */
  private async stop(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.child.stdin.end();
    const kill = setTimeout(() => run.child.kill("SIGKILL"), STOP_GRACE_MS);
    await run.exited;
    clearTimeout(kill);
  }

  /** Stops it for good: its process stopped, every request waiting answered with why. */
  async close(): Promise<void> {
    this.closed = true;
    await this.stop();
  }
}

/** The Embedder over an EmbedProcess, held for the scope; or, switched off, one that says so. */
export const localEmbedder = (options: EmbedProcessOptions = {}) =>
  embeddingsOff()
    ? Effect.succeed<EmbedderApi>({ model: EMBEDDING_NAME, unavailable: () => EMBEDDINGS_OFF, embed: () => Effect.fail(new UnavailableError(EMBEDDINGS_OFF)) })
    : Effect.acquireRelease(Effect.sync(() => new EmbedProcess(options)), (process) => Effect.promise(() => process.close())).pipe(
        Effect.map((process): EmbedderApi => ({
          model: EMBEDDING_NAME,
          unavailable: () => process.unavailable(),
          embed: (texts, kind) =>
            Effect.tryPromise({
              try: () => process.embed(texts, kind),
              catch: (error) => (error instanceof UnavailableError ? error : new UnavailableError((error as Error).message)),
            }),
        })),
      );

/** The Embedder as the module offers it (module.ts's `services`). */
export const embedderLayer = (options: EmbedProcessOptions = {}) => Layer.effect(Embedder, localEmbedder(options));
