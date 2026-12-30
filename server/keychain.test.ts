import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keychainAsked } from "./fixtures/noKeychain.ts";
import { keychainStore, memoryStore, secretTexts } from "./keychain.ts";

vi.mock("./childProcess.ts", async (original) => (await import("./fixtures/noKeychain.ts")).withNoKeychain(await original()));

afterEach(() => expect(keychainAsked.splice(0)).toEqual([]));

describe("a module's secrets", () => {
  it("keeps each value under its name, as it was written, and forgets it", async () => {
    const store = memoryStore();
    await Effect.runPromise(store.set("account:ada@example.com", { refreshToken: "made-up", scopes: ["a b"] }));
    expect(await Effect.runPromise(store.get("account:ada@example.com"))).toEqual({ refreshToken: "made-up", scopes: ["a b"] });
    expect(await Effect.runPromise(store.get("account:bo@example.com"))).toBeNull();
    await Effect.runPromise(store.remove("account:ada@example.com"));
    expect(await Effect.runPromise(store.get("account:ada@example.com"))).toBeNull();
  });

  it("refuses a name that could break security's line", async () => {
    const outcome = await Effect.runPromise(Effect.result(memoryStore().set("two words", 1)));
    expect(outcome._tag).toBe("Failure");
  });

  // `security -i` reads a command a line: a name, label or path with a quote or a line break in it would be one of its own.
  it("refuses it to every caller, whichever way in, and a label or a keychain file that could", async () => {
    const file = "/nowhere/made-up.keychain-db";
    const texts = secretTexts("life-archive-test", { file, platform: "darwin" });
    for (const work of [texts.read("two\nlines"), texts.write("two words", "made-up"), texts.remove('a"quote')]) {
      const outcome = await Effect.runPromise(Effect.result<unknown, { message: string }, never>(work));
      expect(outcome._tag === "Failure" && outcome.failure.message).toMatch(/a secret's name may hold/);
    }
    expect(() => secretTexts("life-archive-test", { file, label: 'Garmin" -A' })).toThrow("a Keychain label may hold no quote");
    expect(() => secretTexts("life-archive-test", { file: "/nowhere/a\nb" })).toThrow("a Keychain file may hold no quote");
  });

  it("refuses off macOS, saying it needs a Mac, without running anything", async () => {
    const outcome = await Effect.runPromise(Effect.result(keychainStore("life-archive-test", undefined, "linux").get("accounts")));
    expect(outcome._tag === "Failure" && outcome.failure.message).toMatch(/not a Mac/);
  });

  it("refuses a service name that could break security's line", () => {
    expect(() => keychainStore("a service")).toThrow(/letters, digits/);
  });
});
