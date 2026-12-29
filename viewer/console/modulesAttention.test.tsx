// @vitest-environment jsdom
// What the shell reads for the Modules entry's dot (modulesAttention.ts): the answer's attention in each tone; none for
// a read that fails, an answer that is not 200 and one not of its shape; read as the console opens and again as the tab
// comes back into view, the latest answer kept; and the words a screen reader says, once a tone.

import "../ui/testing/setup.ts";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PageHalfOutcome } from "../modules.ts";
import { MODULE_LIST_API, type ModulesAttention } from "../modulesWire.ts";
import { attentionName, readAttention, useModulesAttention } from "./modulesAttention.ts";

const answer = (body: unknown, status = 200) => vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));

/** The tab hidden, then shown again, as the browser says it. */
function backIntoView(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => {
  Reflect.deleteProperty(document, "hidden");
});

describe("what the shell reads for the dot", () => {
  it("is the answer's attention, asked at the modules' route", async () => {
    for (const attention of ["broken", "restart", "none"] as const) {
      const get = answer({ attention, modules: [], removed: [] });
      expect(await readAttention(get)).toBe(attention);
      expect(get.mock.calls[0][0]).toBe(MODULE_LIST_API);
    }
  });

  it("is none for a read that fails, an answer that is not 200 and one not of its shape: no dot, and nothing said", async () => {
    expect(await readAttention(vi.fn<typeof fetch>(() => Promise.reject(new TypeError("Failed to fetch"))))).toBe("none");
    expect(await readAttention(answer({ error: "not found" }, 404))).toBe("none");
    expect(await readAttention(answer({ attention: "on fire" }))).toBe("none");
    expect(await readAttention(vi.fn<typeof fetch>(() => Promise.resolve(new Response("not json"))))).toBe("none");
  });

  it("is red too for a page half this browser could not load or left out for a claim, as the Modules page says them", async () => {
    const garden = { id: "garden", name: "Garden", tracks: null, version: null, state: "on", pending: null, from: { kind: "checkout" }, needs: [] };
    const read = (attention: ModulesAttention, outcome: PageHalfOutcome) => readAttention(answer({ attention, modules: [garden], removed: [], problems: [] }), () => ({ garden: outcome }));
    expect(await read("none", { state: "loaded" })).toBe("none");
    expect(await read("none", { state: "failed", message: "garden is not defined" })).toBe("broken");
    expect(await read("restart", { state: "refused", sentence: "Garden claims the table Rain, which Weather holds.", refusal: "module" })).toBe("broken");
    expect(await read("restart", { state: "loaded" })).toBe("restart");
  });

  it("is said once a tone, after the entry's name", () => {
    expect(attentionName("Modules", "broken")).toBe("Modules, something needs attention");
    expect(attentionName("Modules", "restart")).toBe("Modules, a restart is waiting");
    expect(attentionName("Modules", "none")).toBe("Modules");
  });
});

describe("the shell's dot as it follows the server", () => {
  it("is read as the console opens and again as the tab comes back into view, the latest answer kept", async () => {
    const said: ModulesAttention[] = ["broken", "none", "restart"];
    const read = vi.fn(() => Promise.resolve(said.shift()!));
    const { result } = renderHook(() => useModulesAttention(read));
    expect(result.current).toBe("none");
    await act(() => Promise.resolve());
    expect(result.current).toBe("broken");
    // Hidden: nothing asked.
    await act(async () => backIntoView(true));
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => backIntoView(false));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current).toBe("none");
    await act(async () => backIntoView(false));
    expect(result.current).toBe("restart");
  });

  it("keeps the latest read's answer when an earlier one comes after it", async () => {
    const pending: Array<(attention: ModulesAttention) => void> = [];
    const read = () => new Promise<ModulesAttention>((done) => pending.push(done));
    const { result } = renderHook(() => useModulesAttention(read));
    await act(async () => backIntoView(false));
    await act(async () => pending[1]("restart"));
    await act(async () => pending[0]("broken"));
    expect(result.current).toBe("restart");
  });

});
