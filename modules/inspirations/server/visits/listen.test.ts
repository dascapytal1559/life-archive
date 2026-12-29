// What a fetched video's sound is like (listen.ts): the model's answer read, a track kept only when the post's words
// name it, the listener found from its settings, and a listen run end to end through stand-ins for ffmpeg and
// llama-mtmd-cli (shell scripts in a test's own folder), so no model runs here.

import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cliName, findMtmdCli, findProjector, LISTEN_SECONDS, listen, listener, listenPrompt, modelName, readHeard } from "./listen.ts";

const POST = "Quiet harbour evening, built in a week. Music: Lanterns by Quinn Madeup. Sound on.";

describe("the model's answer", () => {
  it("reads its JSON, fenced or not, as one line, and keeps the track the post names", () => {
    const answer = '```json\n{\n  "heard": "Slow ambient music:\\n a music box over a soft pad, calm.",\n  "track": "Lanterns by Quinn Madeup"\n}\n```';
    expect(readHeard(answer, POST)).toEqual({ heard: "Slow ambient music: a music box over a soft pad, calm.", track: "Lanterns by Quinn Madeup" });
  });

  it("with no frames, drops a track the post's words do not name, however sure the model sounds", () => {
    expect(readHeard('{"heard": "Solo piano, slow.", "track": "Clair de Lune by Debussy"}', POST)).toEqual({ heard: "Solo piano, slow.", track: null });
    expect(readHeard('{"heard": "Solo piano, slow.", "track": "Lanterns"}', "A cosy game. Sound on.")).toEqual({ heard: "Solo piano, slow.", track: null });
    expect(readHeard('{"heard": "Solo piano, slow.", "track": "null"}', POST)).toEqual({ heard: "Solo piano, slow.", track: null });
    expect(readHeard('{"heard": "Solo piano, slow.", "track": null}', null)).toEqual({ heard: "Solo piano, slow.", track: null });
  });

  it("keeps a track read from the video's frames (a game's sound settings), several as named, where the post's words name none", () => {
    const answer = '{"heard": "Slow ambient music, a music box.", "track": "Lanterns after Quinn; Low Tide after Riley"}';
    expect(readHeard(answer, "A cosy game. Sound on.", 4)).toEqual({ heard: "Slow ambient music, a music box.", track: "Lanterns after Quinn; Low Tide after Riley" });
    expect(readHeard('{"heard": "Slow ambient music.", "track": "none"}', "A cosy game.", 4)).toEqual({ heard: "Slow ambient music.", track: null });
  });

  it("takes plain words for how it sounds when there is no JSON, and nothing from an empty or broken answer", () => {
    expect(readHeard("The audio features a slow, ambient piece of music.\n", POST)).toEqual({ heard: "The audio features a slow, ambient piece of music.", track: null });
    expect(readHeard("", POST)).toBeNull();
    expect(readHeard('{"heard": ""}', POST)).toBeNull();
    expect(readHeard('{"heard": "half', POST)).toEqual({ heard: '{"heard": "half', track: null });
    expect(readHeard('{"heard": broken}', POST)).toBeNull();
  });

  it("asks for the sound described and the track only as the post's words or frames name it, its words given as data", () => {
    expect(listenPrompt(POST, 0)).toContain(`"""${POST}"""`);
    expect(listenPrompt(POST, 0)).toMatch(/instruments, its tempo .*mood .*texture/);
    expect(listenPrompt(POST, 0)).toMatch(/Never guess it from the sound/);
    expect(listenPrompt(POST, 0)).not.toMatch(/frame/);
    expect(listenPrompt(POST, 4)).toContain("the text shown in its video's 4 frames");
    expect(listenPrompt(POST, 1)).toContain("the text shown in its video's frame");
    expect(listenPrompt(null, 0)).toContain('"""(none)"""');
  });
});

describe("the listener", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "inspiration-listen-test-"));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  const script = (path: string, body: string) => {
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };

  /** A model folder (its GGUF and projector) and a llama.cpp release folder holding a stand-in llama-mtmd-cli printing `answer`. */
  const install = (answer: string) => {
    mkdirSync(join(folder, "models"));
    writeFileSync(join(folder, "models", "Made-Up-Omni-3B-Q4_K_M.gguf"), "");
    writeFileSync(join(folder, "models", "mmproj-Made-Up-Omni-3B-Q8_0.gguf"), "");
    // An older model's projector beside it, named first alphabetically: never the one taken.
    writeFileSync(join(folder, "models", "mmproj-Made-Up-Omni-2B-Q8_0.gguf"), "");
    mkdirSync(join(folder, "llama.cpp", "llama-b99"), { recursive: true });
    mkdirSync(join(folder, "llama.cpp", "llama-b200"), { recursive: true });
    script(join(folder, "llama.cpp", "llama-b99", "llama-mtmd-cli"), "exit 1");
    // It says what it was given, so the test sees the audio and projector it was handed.
    script(join(folder, "llama.cpp", "llama-b200", "llama-mtmd-cli"), `echo "$@" > "${join(folder, "args.txt")}"\necho 'loading model' >&2\ncat <<'EOF'\n${answer}\nEOF`);
    // Its turn on a lock of the test's own, never the machine's.
    return { SOUND_MODEL: join(folder, "models", "Made-Up-Omni-3B-Q4_K_M.gguf"), LLAMA_CPP_HOME: join(folder, "llama.cpp"), MODELS_LOCK: join(folder, "models.lock") };
  };

  it("finds llama-mtmd-cli in the newest release folder (by its number) and the model's own projector beside it, and names them", () => {
    const env = install("{}");
    const found = listener(env);
    expect(found).toEqual({ missing: null, cli: join(folder, "llama.cpp", "llama-b200", "llama-mtmd-cli"), model: env.SOUND_MODEL, projector: join(folder, "models", "mmproj-Made-Up-Omni-3B-Q8_0.gguf"), lock: env.MODELS_LOCK });
    expect(findMtmdCli(found.cli!)).toBe(found.cli);
    expect(findMtmdCli(join(folder, "nowhere"))).toBeNull();
    expect(findProjector(join(folder, "nowhere", "model.gguf"))).toBeNull();
    expect(modelName(env.SOUND_MODEL)).toBe("Made-Up-Omni-3B (Q4_K_M GGUF)");
    expect(modelName("/m/Qwen3-Omni-30B-A3B-Instruct-Q4_K_M.gguf")).toBe("Qwen3-Omni-30B-A3B-Instruct (Q4_K_M GGUF)");
    expect(cliName(found.cli!)).toBe("llama.cpp b200");
    expect(cliName("/usr/local/bin/llama-mtmd-cli")).toBe("llama.cpp");
  });

  it("says why it cannot run: no model named, the model or its projector not here, no llama.cpp", () => {
    expect(listener({}).missing).toBe("no model is named (SOUND_MODEL)");
    expect(listener({ SOUND_MODEL: join(folder, "none.gguf") }).missing).toMatch(/^its model is not on this Mac/);
    mkdirSync(join(folder, "bare"));
    writeFileSync(join(folder, "bare", "model.gguf"), "");
    expect(listener({ SOUND_MODEL: join(folder, "bare", "model.gguf") }).missing).toMatch(/^its projector \(mmproj-\*\.gguf\) is not beside its model/);
    const env = install("{}");
    expect(listener({ SOUND_MODEL: env.SOUND_MODEL }).missing).toBe("llama.cpp's llama-mtmd-cli is not on this Mac (LLAMA_CPP_HOME is not set)");
  });

  describe("a listen", () => {
    let ffmpegDir: string | undefined;
    beforeEach(() => {
      ffmpegDir = process.env.FFMPEG_DIR;
      // A stand-in ffmpeg that makes the file it is asked for (its last argument).
      mkdirSync(join(folder, "ffmpeg"));
      script(join(folder, "ffmpeg", "ffmpeg"), 'for last in "$@"; do :; done\n: > "$last"');
      process.env.FFMPEG_DIR = join(folder, "ffmpeg");
    });
    afterEach(() => {
      if (ffmpegDir === undefined) delete process.env.FFMPEG_DIR;
      else process.env.FFMPEG_DIR = ffmpegDir;
    });

    it("hears the sound's 16 kHz copy with the post's words, and says what heard it", async () => {
      const using = listener(install('{"heard": "Slow ambient music, a music box, calm.", "track": "Lanterns by Quinn Madeup"}'));
      const heard = await Effect.runPromise(listen(using, join(folder, "video.mp4"), { seconds: 30, sound: true }, POST, [join(folder, "frame-1.jpg"), join(folder, "frame-2.jpg")]));
      expect(heard).toEqual({ heard: "Slow ambient music, a music box, calm.", track: "Lanterns by Quinn Madeup", engine: `Made-Up-Omni-3B (Q4_K_M GGUF), llama.cpp b200${process.platform === "darwin" ? " Metal, on this Mac" : ", on this machine"}` });
      const { readFileSync } = await import("node:fs");
      const args = readFileSync(join(folder, "args.txt"), "utf8");
      expect(args).toMatch(/--mmproj \S+mmproj-Made-Up-Omni-3B-Q8_0\.gguf --image \S+frame-1\.jpg --image \S+frame-2\.jpg --audio \S+sound-16k\.wav -p /);
      expect(args).toContain(POST);
      expect(LISTEN_SECONDS).toBe(90);
    });

    it("says why, and its cause, when there is no sound, nothing to hear it with, a failure, or nothing said", async () => {
      const using = listener(install("   "));
      expect(await Effect.runPromise(listen(using, "/x.mp4", { seconds: 30, sound: false }, null))).toEqual({ why: "it has no sound", cause: "no sound" });
      expect(await Effect.runPromise(listen(listener({}), "/x.mp4", { seconds: 30, sound: true }, null))).toEqual({ why: "nothing on this Mac hears it: no model is named (SOUND_MODEL)", cause: "not set up" });
      expect(await Effect.runPromise(listen(using, join(folder, "video.mp4"), { seconds: 30, sound: true }, null))).toEqual({ why: "the listener said nothing of it", cause: "failed" });
      const broken = { ...using, cli: join(folder, "llama.cpp", "llama-b99", "llama-mtmd-cli") };
      expect(await Effect.runPromise(listen(broken, join(folder, "video.mp4"), { seconds: 30, sound: true }, null))).toMatchObject({ why: expect.stringMatching(/^the listener failed: /), cause: "failed" });
    });

    it.skipIf(!existsSync("/usr/bin/lockf"))("hears once it has its turn on the heavy-run lock, and lets it go as it ends", async () => {
      const using = listener(install('{"heard": "Slow ambient music."}'));
      // Another heavy run holds the lock: a second holder of the same file, run by the system's lock tool.
      const holder = spawn("/usr/bin/lockf", ["-k", using.lock!, "/bin/sh", "-c", "echo held; cat >/dev/null"], { stdio: ["pipe", "pipe", "ignore"] });
      await new Promise<void>((held) => holder.stdout!.once("data", () => held()));
      const hearing = Effect.runPromise(listen(using, join(folder, "video.mp4"), { seconds: 30, sound: true }, null, [], 1000));
      // The listen's own time runs only once it has its turn: held past it, it is still heard.
      await new Promise((later) => setTimeout(later, 1500));
      expect(existsSync(join(folder, "args.txt"))).toBe(false);
      holder.stdin!.end();
      expect(await hearing).toMatchObject({ heard: "Slow ambient music." });
    });

    it("says a listen that runs past its time ran out of it: a configuration error, not a failure to try again", async () => {
      const using = listener(install("{}"));
      script(using.cli!, "sleep 5");
      expect(await Effect.runPromise(listen(using, join(folder, "video.mp4"), { seconds: 30, sound: true }, null, [], 1000))).toEqual({ why: "the listener failed: it had not answered after 1 s", cause: "timed out" });
    });
  });
});
