// The resolvers a site host's containers ask (resolvers.ts): how --resolvers is read and the file written from it.
// No address is written here (the privacy check refuses one in the repository): the file's shape is checked with none.

import { describe, expect, it } from "vitest";
import { readResolvers, resolvConf } from "./resolvers.ts";

describe("the site host's resolvers", () => {
  it("refuses a list naming nothing, more than three, or a name rather than an address", () => {
    expect(readResolvers(" , ")).toEqual({ problem: "--resolvers names no address" });
    expect(readResolvers("a,b,c,d")).toMatchObject({ problem: expect.stringMatching(/more than three/) });
    expect(readResolvers("dns.example.org")).toEqual({ problem: '--resolvers takes addresses, not "dns.example.org"' });
  });

  it("writes each address a nameserver line, and asks a lost reply again soon", () => {
    const written = resolvConf([]).split("\n");
    expect(written[0]).toMatch(/^# /);
    expect(written).toContain("options edns0 timeout:2 attempts:3 rotate single-request-reopen");
    expect(resolvConf(["made-up"]).split("\n")).toContain("nameserver made-up");
  });
});
