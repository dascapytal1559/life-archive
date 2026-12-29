// The owner's sign-in on this machine (logins.ts's signInCommand, through signInDoor.ts): the export browser taken, a
// tab of it read, the login handed over only when the page asks for it, typed by the bridge, and the answer kept in
// the trail; the browser let go whatever comes of it. A made-up tab, vault and browser: no Chrome, no login, no archive.

import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Look, SignInAnswer } from "./remote/signIn.ts";

const PAGE = "https://example.com/login";
const f = vi.hoisted(() => ({ release: vi.fn(), detach: vi.fn(), show: vi.fn(), asks: vi.fn(), type: vi.fn(), record: vi.fn(), hand: vi.fn(), said: [] as string[] }));
vi.mock("../dataHome.ts", () => ({ archiveFolder: () => "/made-up/archive" }));
vi.mock("../exportBrowser/browser.ts", () => ({ exportBrowser: () => ({ downloads: "/made-up/downloads" }), endpointOf: () => "127.0.0.1:1" }));
vi.mock("../exportBrowser/hold.ts", () => ({ takeExportBrowser: () => Effect.acquireRelease(Effect.void, () => Effect.sync(f.release)) }));
vi.mock("./remote/browser.ts", () => ({ Tab: { local: async () => ({ navigate: async () => ({}), asks: f.asks, login: f.type, show: f.show, detach: f.detach }) } }));
vi.mock("./remote/login.ts", () => ({ handedLogins: () => ({ login: () => ({ made: "up" }) }) }));
vi.mock("./vault.ts", async (real) => {
  const vault = await real<typeof import("./vault.ts")>();
  return {
  ...vault,
  handOver: () => Effect.try({ try: () => f.hand() as string, catch: (error) => new vault.VaultRefused({ message: (error as Error).message }) }),
  recordAnswer: (_dir: string, answer: unknown, _now?: number, handed = true) => Effect.sync(() => f.record(answer, handed)),
  ruleOf: () => ({ kind: "password", origins: ["https://example.com"], pages: [], signIn: PAGE, jobs: [], dailyLimit: 3, bridge: "local" }),
  localBridgeKeyFile: () => "/made-up/key",
  };
});

import { signInCommand } from "./logins.ts";

const ready: Look = { ready: true, asks: "username", why: "one usable username box, and no usable password box", page: PAGE, shows: 'usable username box "Email"' };
const accepted: SignInAnswer = { status: "accepted", page: PAGE, after: "https://example.com/home", typed: ["username", "password"], typedOn: [PAGE], why: "the page took the password and moved on" };

/** The command run to its end, the test's clock run out under it: how it ended. */
async function signIn(lookOnly = false) {
  const result = Effect.runPromise(Effect.result(signInCommand("example", lookOnly)));
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  f.said.length = 0;
  vi.spyOn(console, "log").mockImplementation((line: string) => void f.said.push(line));
  f.hand.mockReturnValue("c2VhbGVk");
  f.asks.mockResolvedValue(ready);
  f.type.mockResolvedValue(accepted);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the owner's sign-in on this machine", () => {
  it("hands the login over once the page asks for it, types it, keeps the answer, and lets the browser go", async () => {
    expect(await signIn()).toMatchObject({ _tag: "Success" });
    expect(f.hand).toHaveBeenCalledOnce();
    // A sign-in page its owner named: a stop would read its alerts anywhere in it.
    expect(f.type).toHaveBeenCalledWith({ made: "up" }, expect.objectContaining({ alerts: "page" }));
    expect(f.record).toHaveBeenCalledWith({ site: "example", job: "sign-in", via: "sign-in", page: PAGE, after: "https://example.com/home", outcome: "accepted", typed: ["username", "password"] }, true);
    expect(f.said.at(-1)).toBe("example: accepted: the page took the password and moved on to https://example.com/home. Typed: username, then password.");
    expect(f.detach).toHaveBeenCalledOnce();
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("a page that asks for nothing the login answers costs no hand-over: it is kept in the trail, and the command fails saying so", async () => {
    f.asks.mockResolvedValue({ ready: false, asks: "nothing", why: "the page shows no sign-in box: no sign-in box a person could use", page: "https://example.com/home", shows: "1 other box" } satisfies Look);
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "example's sign-in stopped" } });
    expect(f.hand).not.toHaveBeenCalled();
    expect(f.type).not.toHaveBeenCalled();
    expect(f.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: "stopped", typed: [], page: "https://example.com/home", shows: "1 other box" }), false);
    expect(f.said.at(-1)).toBe("example: stopped at https://example.com/home: the page shows no sign-in box: no sign-in box a person could use. Typed: nothing. The page showed: 1 other box.");
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("a stop is kept with what was typed before it, and fails the command", async () => {
    f.type.mockResolvedValue({ status: "stopped", page: PAGE, typed: ["username", "password"], typedOn: [PAGE], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice", shows: 'it says "Wrong password."' } satisfies SignInAnswer);
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "example's sign-in stopped" } });
    expect(f.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: "stopped", typed: ["username", "password"], shows: 'it says "Wrong password."' }), true);
    expect(f.show).not.toHaveBeenCalled();
    expect(f.detach).toHaveBeenCalledOnce();
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("a stop that is the owner's to finish shows him the window and waits until the page asks nothing more", async () => {
    f.type.mockResolvedValue({ status: "stopped", page: PAGE, typed: ["username", "password"], typedOn: [PAGE], why: "the page took the password and now asks for a code", shows: 'usable code box "Code"', owners: true } satisfies SignInAnswer);
    const code: Look = { ready: false, asks: "code", why: "the page asks for a code", page: PAGE, shows: 'usable code box "Code"', owners: true };
    f.asks.mockResolvedValueOnce(ready).mockResolvedValueOnce(code).mockResolvedValueOnce(code).mockResolvedValue({ ready: false, asks: "nothing", why: "the page shows no sign-in box", page: "https://example.com/home", shows: "no boxes" } satisfies Look);
    expect(await signIn()).toMatchObject({ _tag: "Success" });
    expect(f.show).toHaveBeenCalledOnce();
    expect(f.asks).toHaveBeenCalledTimes(4);
    expect(f.said.at(-1)).toBe("example: the page asks nothing more, at https://example.com/home.");
    // The browser is held until then, and let go after.
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("a signed-in page with an email box of its own, on another page than the stop's, asks nothing more of the owner", async () => {
    f.type.mockResolvedValue({ status: "stopped", page: PAGE, typed: ["username", "password"], typedOn: [PAGE], why: "the page took the password and now asks for a code", shows: 'usable code box "Code"', owners: true } satisfies SignInAnswer);
    const code: Look = { ready: false, asks: "code", why: "the page asks for a code", page: PAGE, shows: 'usable code box "Code"', owners: true };
    const account: Look = { ready: true, asks: "username", why: "one usable username box, and no usable password box", page: "https://example.com/account", shows: 'usable username box "Contact email"' };
    f.asks.mockResolvedValueOnce(ready).mockResolvedValueOnce(code).mockResolvedValue(account);
    expect(await signIn()).toMatchObject({ _tag: "Success" });
    expect(f.asks).toHaveBeenCalledTimes(3);
    expect(f.said.at(-1)).toBe("example: the page asks nothing more, at https://example.com/account.");
  });

  it("a username asked again on the page the sign-in stopped at is still the owner's to finish", async () => {
    f.type.mockResolvedValue({ status: "stopped", page: PAGE, typed: ["password"], typedOn: [PAGE], why: "the page took the password and now asks for a code", owners: true } satisfies SignInAnswer);
    f.asks.mockResolvedValueOnce(ready).mockResolvedValue(ready);
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "example's sign-in stopped" } });
  });

  it("a username asked again on a page the sign-in typed on, though not the one it stopped at, is still the owner's to finish", async () => {
    const identifier = "https://example.com/identifier";
    const challenge = "https://example.com/challenge";
    f.type.mockResolvedValue({ status: "stopped", page: challenge, after: "https://example.com/verify", typed: ["username", "password"], typedOn: [identifier, challenge], why: "the page took the password and now asks for a code", owners: true } satisfies SignInAnswer);
    // A wrong code sends the tab back to where the username was typed, with a username box drawn anew.
    f.asks.mockResolvedValueOnce(ready).mockResolvedValue({ ...ready, page: identifier } satisfies Look);
    const started = Date.now();
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "example's sign-in stopped" } });
    expect(Date.now() - started).toBeGreaterThanOrEqual(10 * 60_000);
  });

  it("a look's record keeps what the page showed of its boxes, never its alert's words", async () => {
    f.asks.mockResolvedValue({ ready: false, asks: "nothing", why: "the page shows no sign-in box", page: "https://example.com/home", shows: "1 other box", says: '"Code sent to ada_sample@example.com"' } satisfies Look);
    expect(await signIn()).toMatchObject({ _tag: "Failure" });
    expect(f.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: "stopped", shows: "1 other box" }), false);
    expect(JSON.stringify(f.record.mock.calls)).not.toContain("ada_sample");
    expect(f.said.at(-1)).toBe('example: stopped at https://example.com/home: the page shows no sign-in box. Typed: nothing. The page showed: 1 other box; it says "Code sent to ada_sample@example.com".');
  });

  it("an owner who does not come is waited for ten minutes, and the browser is then let go", async () => {
    const code: Look = { ready: false, asks: "code", why: "the page asks for a code", page: PAGE, shows: 'usable code box "Code"', owners: true };
    f.type.mockResolvedValue({ status: "stopped", page: PAGE, typed: ["password"], typedOn: [PAGE], why: "the page took the password and now asks for a code", owners: true } satisfies SignInAnswer);
    f.asks.mockResolvedValueOnce(ready).mockResolvedValue(code);
    const started = Date.now();
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "example's sign-in stopped" } });
    expect(Date.now() - started).toBeGreaterThanOrEqual(10 * 60_000);
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("a bridge that fails as it types is kept as a refusal, and the browser is let go", async () => {
    f.type.mockRejectedValue(new Error("the browser went away"));
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "the browser went away" } });
    expect(f.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: "refused", why: "the browser went away" }), true);
    expect(f.detach).toHaveBeenCalledOnce();
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("lets the browser go when the vault hands nothing over", async () => {
    f.hand.mockImplementation(() => {
      throw new Error("no login");
    });
    expect(await signIn()).toMatchObject({ _tag: "Failure", failure: { message: "no login" } });
    expect(f.type).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledOnce();
  });

  it("with --look, says what the page asks: no login handed over, nothing typed, nothing in the trail", async () => {
    expect(await signIn(true)).toMatchObject({ _tag: "Success" });
    expect(f.said.at(-1)).toBe(`example: the page at ${PAGE} asks for a username (one usable username box, and no usable password box): a sign-in would type here. It shows: usable username box "Email".`);
    expect(f.hand).not.toHaveBeenCalled();
    expect(f.type).not.toHaveBeenCalled();
    expect(f.record).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledOnce();
  });
});
