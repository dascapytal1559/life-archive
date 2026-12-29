import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { keychainStore, memoryStore } from "./keychain.ts";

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

  it("refuses off macOS, saying it needs a Mac, without running anything", async () => {
    const outcome = await Effect.runPromise(Effect.result(keychainStore("life-archive-test", undefined, "linux").get("accounts")));
    expect(outcome._tag === "Failure" && outcome.failure.message).toMatch(/not a Mac/);
  });

  it("refuses a service name that could break security's line", () => {
    expect(() => keychainStore("a service")).toThrow(/letters, digits/);
  });
});
