// The look's two local models (look.ts), run on this machine and never reached from anywhere else: the photos module's
// morning pass's pair (1 to 4 December 2026), which the captain's trial evening confirmed on his own photos, brought back
// by his word of 6 December 2026 ("if those two models together can parse dinner properly, then I don't see a need to
// actually give the providers my photos just yet"):
//
// - SigLIP2 so400m sorts every small picture of the day into the kind of photo it is closest to (models/photo_sort.py,
//   run by the Python PHOTO_LOOK_PYTHON names over the model's folder PHOTO_LOOK_SIGLIP). The pictures go to it on its
//   stdin and its answers come back on its stdout, so no picture is written to a file;
// - Gemma 4 12B, through llama.cpp's llama-server listening on the loopback alone (its GGUF PHOTO_LOOK_MODEL, its
//   projector `mmproj-*.gguf` beside it; llama.cpp's folder LLAMA_CPP_HOME, as the inspirations' listener finds it):
//   of each photo SigLIP2 took for a meal, is it one and what is its dish; and how well it shows each meal he described
//   (0 to 10). It is shown each small picture made up to LOOK_EDGE pixels in memory, which it reads far better than the
//   288-pixel picture itself.
//
// Each setting not named takes the place the models were kept on 6 December 2026, under the folder of the archive's
// models (LIFE_ARCHIVE_MODELS, else ~/.cache/life-archive/models, as the inspirations' embeddings model): so a machine
// that keeps them there names nothing. Where one is missing the look says what is missing (LookSetup's missing) and no
// photo is looked at; nothing ever falls back to the archive's AI.
//
// Each runs as a process named for what it does ("Photo look sorter", "Photo look model"), started for one look and
// stopped as it ends, and each takes its turn among the archive's big local models while it runs (the SDK's modelTurn,
// on the heavy-run lock MODELS_LOCK names), so neither loads beside Nemotron, the inspirations' listener or a whole test
// run. What either answers of a photo is worked out from its pixels (personal): it goes back to the run alone, never to a
// log; a model that fails is said by what failed and its exit, never by what it read.

import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Data, Effect, type Scope } from "effect";
import { modelsLock, modelTurn, pathSetting, spawnScoped } from "life-archive/sdk/server.ts";
import sharp from "sharp";
import type { Picture } from "../services.ts";
import { dishWords, type Meal } from "./words.ts";

/** A model that could not answer, or could not run here: what failed, in plain words, never what it was reading. */
export class LookFailed extends Data.TaggedError("LookFailed")<{ readonly message: string }> {}

/** The models are not on this machine: what is missing, in plain words. How a machine stands, no failure of a run: nothing is tried again until they are. */
export class ModelsMissing extends Data.TaggedError("ModelsMissing")<{ readonly message: string }> {}

/** The kinds of photo SigLIP2 sorts into (photo_sort.py's LABELS). */
export const PHOTO_KINDS = ["meal", "workout", "place", "receipt", "people", "other"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/** What SigLIP2 makes of one picture: the kind it is nearest, and the nearest kind that is no meal. */
export interface Sorted {
  readonly kind: PhotoKind;
  readonly notMeal: Exclude<PhotoKind, "meal">;
}

/** What Gemma makes of a picture: whether it is a meal and, for one, its dish in a few words ("" for none). */
export interface MealLook {
  readonly meal: boolean;
  readonly dish: string;
}

/** Gemma, running for one look: each question one request to the server it started. */
export interface Looker {
  readonly look: (picture: Picture) => Effect.Effect<MealLook, LookFailed>;
  /** How well the picture shows `meal` as `food` describes it, 0 (another dish) to 10 (this dish). */
  readonly score: (picture: Picture, meal: Meal, food: string) => Effect.Effect<number, LookFailed>;
}

/** The look's models: SigLIP2 over every picture of a look, and Gemma for its scope. */
export interface LookModels {
  /** Why they cannot run here, in words, or null when they can. */
  readonly missing: string | null;
  /** Each picture's kind, in their order. */
  readonly sort: (pictures: readonly Picture[]) => Effect.Effect<readonly Sorted[], LookFailed>;
  /** Gemma started, stopped as the scope closes. */
  readonly looker: Effect.Effect<Looker, LookFailed, Scope.Scope>;
}

/** Where this machine's models are; `missing` says, in words, what is not here. */
export interface LookSetup {
  readonly missing: string | null;
  readonly python: string;
  readonly siglip: string;
  readonly server: string | null;
  readonly model: string;
  readonly projector: string | null;
  /** The heavy-run lock each model takes its turn on (MODELS_LOCK), or null for none. */
  readonly lock: string | null;
}

/** llama-server: the program named, or in the folder named (or its bin/), or in its newest release folder in it (llama-b12835 after llama-b12284). */
export function findLlamaServer(path: string): string | null {
  if (!existsSync(path)) return null;
  if (statSync(path).isFile()) return path;
  const releases = readdirSync(path).sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  for (const dir of [path, join(path, "bin"), ...releases.flatMap((release) => [join(path, release), join(path, release, "bin")])]) {
    if (existsSync(join(dir, "llama-server"))) return join(dir, "llama-server");
  }
  return null;
}

/** The model's projector beside it (`mmproj-*.gguf`): the one whose name, after `mmproj-`, starts most like the model's. */
export function findProjector(model: string): string | null {
  const folder = dirname(model);
  if (!existsSync(folder)) return null;
  const own = basename(model).toLowerCase();
  const alike = (name: string) => {
    const its = name.toLowerCase().replace(/^mmproj[-_.]?/, "");
    let n = 0;
    while (n < its.length && its[n] === own[n]) n++;
    return n;
  };
  const found = readdirSync(folder).filter((name) => /^mmproj.*\.gguf$/i.test(name)).sort().sort((a, b) => alike(b) - alike(a));
  return found.length > 0 ? join(folder, found[0]!) : null;
}

/** Where a setting's value is read: the environment, then the `.env.local` of the checkout at `root`; `home` is ~. */
export interface SettingsFrom {
  readonly env?: NodeJS.ProcessEnv;
  readonly root?: string;
  readonly home?: string;
}

/**
 * This machine's models, from PHOTO_LOOK_PYTHON, PHOTO_LOOK_SIGLIP, PHOTO_LOOK_MODEL, LLAMA_CPP_HOME and MODELS_LOCK (the
 * environment, then .env.local), each not named taking its default: the models under LIFE_ARCHIVE_MODELS (else
 * ~/.cache/life-archive/models), SigLIP2's Python in ~/.cache/life-archive/photo-meals/venv, llama.cpp in
 * ~/.cache/life-archive/llama.cpp.
 */
export function lookSetup({ env = process.env, root, home = homedir() }: SettingsFrom = {}): LookSetup {
  const from = { env, ...(root ? { root } : {}) };
  const own = (path: string) => (path.startsWith("~/") ? join(home, path.slice(2)) : path);
  const setting = (key: string, fallback: string) => {
    const named = pathSetting(key, from);
    return named === undefined ? fallback : own(named);
  };
  const cache = join(home, ".cache", "life-archive");
  const models = setting("LIFE_ARCHIVE_MODELS", join(cache, "models"));
  const python = setting("PHOTO_LOOK_PYTHON", join(cache, "photo-meals", "venv", "bin", "python"));
  const siglip = setting("PHOTO_LOOK_SIGLIP", join(models, "siglip2-so400m-patch14-384"));
  const model = setting("PHOTO_LOOK_MODEL", join(models, "gemma4-12b", "gemma-4-12B-it-Q4_0.gguf"));
  const llamaHome = setting("LLAMA_CPP_HOME", join(cache, "llama.cpp"));
  const server = findLlamaServer(llamaHome);
  const projector = existsSync(model) ? findProjector(model) : null;
  let missing: string | null = null;
  if (!existsSync(python)) missing = `SigLIP2's Python is not on this machine (${python}; PHOTO_LOOK_PYTHON names another)`;
  else if (!existsSync(join(siglip, "config.json"))) missing = `SigLIP2 is not in its folder (${siglip}; PHOTO_LOOK_SIGLIP names another)`;
  else if (!existsSync(model)) missing = `Gemma is not on this machine (${model}; PHOTO_LOOK_MODEL names another)`;
  else if (!projector) missing = `Gemma's projector (mmproj-*.gguf) is not beside it (${dirname(model)})`;
  else if (!server) missing = `llama.cpp's llama-server is not on this machine (${llamaHome}; LLAMA_CPP_HOME names another)`;
  return { missing, python, siglip, server, model, projector, lock: modelsLock(env) };
}

// ---- What Gemma is asked, and how its answers are read ----------------------------------------------------------------

/** The proof of concept's question of a photo, asking only for what is used, so an answer is short and never cut off. */
export const PHOTO_PROMPT = `Look at this photo. Reply with JSON only, in this shape:
{"meal": true or false, "dish": "short name of the dish, or empty"}
"meal" is true when the photo shows a meal, a dish, a snack, or food being prepared to eat (ingredients on a board count). It is false for anything else, including shop shelves, empty kitchens and drinks on their own. Words that name food (a receipt, a menu, a sign) are not food: a photo of text is false.`;

/** The proof of concept's match by looking (14 of 14 with SigLIP2's ranking beside it), for any meal of the day. */
export const scorePrompt = (meal: Meal, food: string): string => `Someone described the ${meal} they had:
"${food.replace(/"/g, "'")}"

Does this photo show that ${meal}? The description may mention things a photo cannot show (sauces, seasoning, taste, how it was cooked), and a photo may not show every ingredient: judge by the kind of dish and its main visible ingredients. Rate from 0 (clearly a different dish) to 10 (clearly this dish).
Reply with JSON only: {"score": <0-10>, "why": "one short sentence"}`;

/** The JSON object in a model's answer, or null. */
function jsonIn(answer: string): Record<string, unknown> | null {
  const cleaned = answer.replace(/```(?:json)?/gi, "");
  for (const candidate of [cleaned, /\{[\s\S]*\}/.exec(cleaned)?.[0]]) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // Not this one.
    }
  }
  return null;
}

/** A look's answer: whether it is a meal, with its dish (words.ts's dishWords; none for one that is no meal); null for one that does not say (cut off, or no such answer), which is never taken for a no. */
export function readLook(answer: string): MealLook | null {
  const said = jsonIn(answer);
  if (typeof said?.meal !== "boolean") return null;
  return { meal: said.meal, dish: said.meal ? dishWords(said.dish) : "" };
}

/** A score's answer, 0 to 10; null for one that gives none, which is never taken for a 0. */
export function readScore(answer: string): number | null {
  const said = jsonIn(answer)?.score;
  const score = typeof said === "number" || (typeof said === "string" && said.trim() !== "") ? Number(said) : NaN;
  return Number.isFinite(score) ? Math.max(0, Math.min(10, score)) : null;
}

/** SigLIP2's answer for `count` pictures: a kind and the nearest kind that is no meal each; null for any other answer. */
export function readSorted(answer: string, count: number): Sorted[] | null {
  const kinds = jsonIn(answer)?.kinds;
  if (!Array.isArray(kinds) || kinds.length !== count) return null;
  const sorted: Sorted[] = [];
  for (const one of kinds) {
    const [kind, notMeal] = Array.isArray(one) ? (one as unknown[]) : [];
    const known = (said: unknown): said is PhotoKind => (PHOTO_KINDS as readonly unknown[]).includes(said);
    if (!known(kind) || !known(notMeal) || notMeal === "meal") return null;
    sorted.push({ kind, notMeal });
  }
  return sorted;
}

// ---- The models, run ------------------------------------------------------------------------------------------------

/**
 * The edge, in pixels, a small picture (288 px, as the photos module holds it) is made up to before Gemma sees it, in
 * memory. Measured on the proof of concept's public test photos (1 December 2026): handed the 288-pixel picture itself,
 * Gemma scored nearly every dish 10 against every note (8 of 14 notes matched, a note with no photo matched to two); the
 * same picture made up to 768 pixels scored each pair as the 1280-pixel original did. No detail is added: its vision
 * encoder reads too small a picture badly.
 */
export const LOOK_EDGE = 768;

/** `picture` made up to LOOK_EDGE on its longer side as a JPEG, in memory. */
const forLooking = (picture: Picture): Effect.Effect<Buffer, LookFailed> =>
  Effect.tryPromise({
    try: () => sharp(picture.data).resize(LOOK_EDGE, LOOK_EDGE, { fit: "inside", withoutEnlargement: false, kernel: "lanczos3" }).jpeg({ quality: 90 }).toBuffer(),
    catch: () => new LookFailed({ message: "a small picture could not be made up for Gemma" }),
  });

/** The sorter's script, beside this module. */
const SORTER = fileURLToPath(new URL("../models/photo_sort.py", import.meta.url));

/** The longest SigLIP2 may take: the model loaded (some 10 s) and a day's pictures (well under a second each). */
const SORT_MS = 10 * 60_000;
/** The longest Gemma may take to load, read from disk cold. */
const LOAD_MS = 4 * 60_000;
/** The longest one question may take. */
const ASK_MS = 3 * 60_000;

/** A port free on the loopback now, for the server to listen on. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("no port"))));
    });
  });

/** A folder of the look's own, only its owner's, removed as its scope closes: where the server's named link lives. */
const ownFolder = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "photo-look-"))),
  (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
);

/** The models of `setup`, run on this machine. */
export function localModels(setup: LookSetup): LookModels {
  const failed = (message: string) => new LookFailed({ message });

  const sort = (pictures: readonly Picture[]): Effect.Effect<readonly Sorted[], LookFailed> =>
    pictures.length === 0
      ? Effect.succeed([])
      : Effect.scoped(
          Effect.gen(function* () {
            if (setup.missing) return yield* failed(setup.missing);
            yield* modelTurn("the day reconcile's photo sorter (SigLIP2)", { lock: setup.lock }).pipe(Effect.mapError((turn) => failed(turn.message)));
            // Started under a name that says what it is (a venv's Python must keep its own path, so the name is its argv[0]).
            const { child, exited } = yield* spawnScoped(() => spawn(setup.python, ["-I", SORTER], { argv0: "Photo look sorter", stdio: ["pipe", "pipe", "pipe"] }));
            let stdout = "";
            let stderr = "";
            child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
            child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-600)));
            child.on("error", () => undefined);
            child.stdin!.on("error", () => undefined);
            child.stdin!.end(JSON.stringify({ model: setup.siglip, images: pictures.map((picture) => Buffer.from(picture.data).toString("base64")) }));
            const ended = yield* exited.pipe(
              Effect.timeoutOrElse({ duration: SORT_MS, orElse: () => Effect.fail(failed(`SigLIP2 had not answered after ${SORT_MS / 60_000} minutes`)) }),
            );
            // Its stderr carries Python's own complaints (a missing package, the model's folder), never a picture's.
            if (ended.code !== 0) return yield* failed(`SigLIP2 stopped (exit ${ended.code ?? ended.signal}): ${stderr.trim().split("\n").at(-1) ?? ""}`);
            const sorted = readSorted(stdout, pictures.length);
            if (sorted === null) return yield* failed("SigLIP2 answered something other than one kind a picture");
            return sorted;
          }),
        );

  const looker: Effect.Effect<Looker, LookFailed, Scope.Scope> = Effect.gen(function* () {
    if (setup.missing || !setup.server || !setup.projector) return yield* failed(setup.missing ?? "Gemma cannot run here");
    // Its turn, held as long as Gemma is up: until the look's scope closes.
    yield* modelTurn("the day reconcile's photo model (Gemma 4 12B)", { lock: setup.lock }).pipe(Effect.mapError((turn) => failed(turn.message)));
    const folder = yield* ownFolder;
    // The server under a name that says what it is: a link named so, which it loads its own libraries beside as ever.
    const named = join(folder, "Photo look model");
    yield* Effect.promise(() => symlink(setup.server!, named));
    const port = yield* Effect.promise(freePort);
    const args = ["-m", setup.model, "--mmproj", setup.projector, "--host", "127.0.0.1", "--port", String(port), "-ngl", "99", "-c", "16384", "-np", "1", "--no-webui"];
    const { child, ended } = yield* spawnScoped(() => spawn(named, args, { stdio: ["ignore", "ignore", "pipe"] }));
    let stderr = "";
    child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-600)));
    child.on("error", () => undefined);
    const base = `http://127.0.0.1:${port}`;
    // Ready once it says so; its stderr is read only until then, before it has been given anything of his.
    const started = Date.now();
    while (true) {
      if (ended()) return yield* failed(`Gemma stopped as it loaded: ${stderr.trim().split("\n").at(-1) ?? ""}`);
      const ready = yield* Effect.promise(() => fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false));
      if (ready) break;
      if (Date.now() - started > LOAD_MS) return yield* failed(`Gemma had not loaded after ${LOAD_MS / 60_000} minutes`);
      yield* Effect.sleep(500);
    }
    child.stderr!.removeAllListeners("data");
    child.stderr!.resume();

    const ask = (content: unknown[], maxTokens: number): Effect.Effect<string, LookFailed> =>
      Effect.tryPromise({
        try: async () => {
          const answer = await fetch(`${base}/v1/chat/completions`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ messages: [{ role: "user", content }], temperature: 0, max_tokens: maxTokens, response_format: { type: "json_object" }, chat_template_kwargs: { enable_thinking: false } }),
            signal: AbortSignal.timeout(ASK_MS),
          });
          if (!answer.ok) throw new Error(`it answered ${answer.status}`);
          const body = (await answer.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
          const said = body.choices?.[0]?.message?.content;
          if (typeof said !== "string") throw new Error("it answered no words");
          return said;
        },
        catch: (error) => failed(ended() ? "Gemma stopped while answering" : `Gemma did not answer: ${(error as Error).name === "TimeoutError" ? `nothing after ${ASK_MS / 60_000} minutes` : (error as Error).message}`),
      });
    const shown = (jpeg: Buffer) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } });
    const text = (words: string) => ({ type: "text", text: words });
    /** `question` asked of a picture, its answer as `read` has it; one that cannot be read fails the look, said by its length alone. */
    const asked = <A>(picture: Picture, question: string, maxTokens: number, read: (answer: string) => A | null): Effect.Effect<A, LookFailed> =>
      forLooking(picture).pipe(
        Effect.flatMap((big) => ask([shown(big), text(question)], maxTokens)),
        Effect.flatMap((answer) => {
          const found = read(answer);
          return found === null ? Effect.fail(failed(`Gemma's answer could not be read (${answer.length} characters)`)) : Effect.succeed(found);
        }),
      );

    return {
      look: (picture) => asked(picture, PHOTO_PROMPT, 200, readLook),
      score: (picture, meal, food) => asked(picture, scorePrompt(meal, food), 120, readScore),
    } satisfies Looker;
  });

  return { missing: setup.missing, sort, looker };
}
