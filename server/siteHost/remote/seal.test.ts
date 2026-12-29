// A site's login sealed to the bridge's key (seal.ts) and the bridge's handed logins (login.ts): made-up logins and
// keys. Sealed, it holds neither its secret nor its username in the clear; it opens only as its own site's, with the
// bridge's private key, unchanged; and where it may be typed is sealed with it.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { newLockKeys } from "./lock.ts";
import { handedLogins, MAX_FILLS, refusedAt } from "./login.ts";
import { openLogin, sealLogin } from "./seal.ts";

const bridge = newLockKeys();
const scratch = mkdtempSync(join(tmpdir(), "sealed-logins-"));
const keyFile = join(scratch, "bridge.key");
writeFileSync(keyFile, bridge.privateKey);
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const CLASS = { kind: "password", origins: ["https://classes.example.org"], pages: ["^/(login|users/sign_in)"], username: "quinn@example.org", secret: "made-up-password" } as const;

describe("a sealed login", () => {
  it("holds neither its secret nor its username in the clear, and opens with the bridge's key as its own site's", () => {
    const sealed = sealLogin("class-site", CLASS, bridge.publicKey);
    expect(sealed.includes(Buffer.from("made-up-password"))).toBe(false);
    expect(sealed.includes(Buffer.from("quinn@example.org"))).toBe(false);
    const login = openLogin("class-site", sealed, bridge.privateKey);
    expect(login).toMatchObject({ kind: "password", origins: ["https://classes.example.org"], username: "quinn@example.org", secret: "made-up-password", dialog: null });
    expect(refusedAt(login, "https://classes.example.org/login?next=/library")).toBeNull();
    expect(refusedAt(login, "https://classes.example.org/library")).toMatch(/a page of https:\/\/classes\.example\.org its login is not for/);
    expect(refusedAt(login, "https://classes.example.org.evil.example/login")).toMatch(/not an address its login is for/);
  });

  it("does not open under another site's name, with another key, with the public key, or with one byte of it changed", () => {
    const sealed = sealLogin("class-site", CLASS, bridge.publicKey);
    expect(() => openLogin("facebook", sealed, bridge.privateKey)).toThrow(/sealed for another name|did not open/);
    expect(() => openLogin("class-site", sealed, newLockKeys().privateKey)).toThrow(/not locked to this key/);
    expect(() => openLogin("class-site", sealed, bridge.publicKey)).toThrow();
    for (const at of [sealed.length - 40, sealed.length - 5]) {
      const changed = Buffer.from(sealed);
      changed[at] ^= 1;
      expect(() => openLogin("class-site", changed, bridge.privateKey)).toThrow(/did not open/);
    }
  });

  it("is refused at sealing when where it may be typed is not https origins and patterns, or a PIN names no dialog", () => {
    expect(() => sealLogin("plain", { ...CLASS, origins: ["http://classes.example.org"] }, bridge.publicKey)).toThrow(/https/);
    expect(() => sealLogin("pin", { kind: "pin", origins: ["https://chat.example.org"], pages: [], username: null, secret: "123456" }, bridge.publicKey)).toThrow(/dialog/);
    expect(() => sealLogin("../x", CLASS, bridge.publicKey)).toThrow(/no site's name/);
    const pin = openLogin("pin", sealLogin("pin", { kind: "pin", origins: ["https://chat.example.org"], pages: [], dialog: "^Enter your PIN$", username: null, secret: "123456" }, bridge.publicKey), bridge.privateKey);
    expect(pin.dialog?.test("Enter your PIN")).toBe(true);
  });
});

describe("a bridge's handed logins", () => {
  it("open only a site handed to them, and refuse past the session's count", () => {
    const logins = handedLogins(new Map([["class-site", sealLogin("class-site", CLASS, bridge.publicKey)]]), keyFile, "session");
    expect(() => logins.login("facebook")).toThrow(/no login for facebook was handed/);
    for (let i = 0; i < MAX_FILLS; i++) expect(logins.login("class-site").secret).toBe("made-up-password");
    expect(() => logins.login("class-site")).toThrow(new RegExp(`typed ${MAX_FILLS} times already`));
  });

  it("refuse a sealed login renamed to another site's", () => {
    const logins = handedLogins(new Map([["facebook", sealLogin("class-site", CLASS, bridge.publicKey)]]), keyFile, "session");
    expect(() => logins.login("facebook")).toThrow(/did not open/);
  });
});
