// What the code asks of the machine (machine.ts), on made-up files, and on this repository.

import { describe, expect, it } from "vitest";
import { LIST_FILE, machineProblems, programsRun, repositoryMachineProblems } from "./machine.ts";

const files = (given: Record<string, string>) => new Map(Object.entries(given));

describe("a program a script runs", () => {
  it("is a whole string that is its name, or a path ending in it, handed on as an argument or a list's first word", () => {
    const code = ['spawn("plutil", ["-p", file]);', 'await run("/usr/bin/security", ["-i"]);', "const command = [`/bin/launchctl`, 'print'].join(' ');"].join("\n");
    expect(programsRun(code, ["plutil", "security", "launchctl"])).toEqual(["1: plutil", "2: security", "3: launchctl"]);
  });

  it("is never a sentence that names one, nor a longer word", () => {
    expect(programsRun('console.log("Run it now with: launchctl kickstart gui/501/local.pond");\nconst kind = { security: "high" };\nrun("security-audit");', ["launchctl", "security"])).toEqual([]);
  });
});

describe("a macOS program (unasked)", () => {
  const asking = 'if (process.platform !== "darwin") throw new Error("the pond\'s photo needs macOS\'s sips: send a JPEG instead");\nawait run("sips", [file]);';
  const blind = 'await run("/usr/bin/sips", [file]);';

  it("is run only by a file that asks the platform", () => {
    expect(machineProblems({ files: files({ "server/pond.ts": asking }) })).toEqual([]);
    expect(machineProblems({ files: files({ "server/pond.ts": blind }) })).toEqual([
      'server/pond.ts runs a macOS program (1: sips) without asking the platform: ask first (process.platform === "darwin"), and off macOS say what to do instead.',
    ]);
  });

  it("is not looked for in a test, a comment or a file that is no script", () => {
    expect(machineProblems({ files: files({ "server/pond.test.ts": `const has = existsSync("/usr/bin/sips");\n${blind}`, "server/reeds.ts": `// ${blind}`, "docs/pond.md": blind }) })).toEqual([]);
  });
});

describe("launchd, the Keychain and the Mac's notifications (moduleCalls)", () => {
  const own = 'if (process.platform === "darwin") await run("/usr/bin/security", ["find-generic-password", "-s", "pond"]);';

  it("are never run by a module's file itself, whether or not it asks the platform", () => {
    expect(machineProblems({ files: files({ "server/keys.ts": own, "server/notify.ts": 'if (os === "darwin") spawnSync("osascript", ["-e", script]);', "server/sync.ts": 'if (os === "darwin") execFile("/bin/launchctl", ["kickstart", label]);' }), at: "modules/pond/", module: true })).toEqual([
      expect.stringMatching(/^modules\/pond\/server\/keys\.ts runs 1: security itself: launchd, the Keychain and the Mac's notifications are the core's to run/),
      expect.stringMatching(/^modules\/pond\/server\/notify\.ts runs 1: osascript itself/),
      expect.stringMatching(/^modules\/pond\/server\/sync\.ts runs 1: launchctl itself/),
    ]);
  });

  it("are the core's own to run", () => {
    expect(machineProblems({ files: files({ "server/keychain.ts": own }) })).toEqual([]);
  });

  it("may be named in what a module says, run in its tests, and reached through the core's door", () => {
    const fine = { "server/keys.ts": 'import { keychainStore } from "life-archive/sdk/server.ts";\nexport const keys = keychainStore("pond");', "server/say.ts": "console.log(`launchctl kickstart ${label} runs it now`);", "server/keys.test.ts": `const has = existsSync("/usr/bin/security");\n${own}` };
    expect(machineProblems({ files: files(fine), at: "modules/pond/", module: true })).toEqual([]);
  });
});

describe("a test (tests)", () => {
  it("starts no program a machine may not have: none by a path from the root, nor a checksum tool or a macOS program by name", () => {
    const test = ['const sum = execFileSync("shasum", ["-a", "256", file]);', 'spawnSync("/usr/bin/node", [script]);', 'await run("/usr/bin/clang", ["-o", out, source]);'].join("\n");
    expect(machineProblems({ files: files({ "server/pond.test.ts": test }) })).toEqual([
      "server/pond.test.ts starts a program a machine may not have (1: shasum, 2: /usr/bin/node, 3: /usr/bin/clang): ask for it first in this file (existsSync of its path, or process.platform) and skip where it is absent, or start what every machine running the tests has (process.execPath for Node).",
    ]);
  });

  it("may start the shell, Node as it runs, a program found on the PATH, and one it asked for first", () => {
    const fine = {
      "server/shell.test.ts": 'spawnSync("/bin/sh", ["-c", "true"]);\nspawnSync(process.execPath, [script]);\nexecFileSync("git", ["init"]);',
      "server/there.test.ts": 'const has = existsSync("/usr/bin/security");\nit.skipIf(!has)("reads the keychain", () => void spawnSync("/usr/bin/security", ["list-keychains"]));',
      "server/mac.test.ts": 'const mac = process.platform === "darwin";\nit.skipIf(!mac)("signs", () => void spawnSync("/usr/bin/codesign", ["--verify", out]));',
      "server/pond.ts": 'spawnSync("/usr/bin/node", [script]);',
    };
    expect(machineProblems({ files: files(fine) })).toEqual([]);
  });
});

describe("an owner's list", () => {
  const blind = 'await run("/usr/bin/security", ["-i"]);';
  const why = "kept as it was until the owner says";

  it("lets a file off the rules its entry names, and no other", () => {
    const list = { "server/keys.ts": { rules: ["moduleCalls" as const], why } };
    expect(machineProblems({ files: files({ "server/keys.ts": blind }), list, at: "modules/pond/", module: true })).toEqual([expect.stringMatching(/^modules\/pond\/server\/keys\.ts runs a macOS program \(1: security\) without asking the platform/)]);
    expect(machineProblems({ files: files({ "server/keys.ts": blind }), list: { "server/keys.ts": { rules: ["unasked", "moduleCalls"], why } }, at: "modules/pond/", module: true })).toEqual([]);
  });

  it("is a ratchet: an entry for a file that keeps the rule now, or is gone, is taken off", () => {
    const list = { "server/keys.ts": { rules: ["unasked" as const, "moduleCalls" as const], why }, "server/gone.ts": { rules: ["unasked" as const], why } };
    expect(machineProblems({ files: files({ "server/keys.ts": `if (process.platform === "darwin") ${blind}` }), list, at: "modules/pond/", module: true })).toEqual([
      `modules/pond/server/keys.ts keeps the rule unasked now: take it off the file's entry in modules/pond/${LIST_FILE} (and the entry, once it lets nothing by).`,
      `modules/pond/server/gone.ts is no script of modules/pond/ any more: take its entry off modules/pond/${LIST_FILE}.`,
    ]);
  });

  it("names a rule of its owner's and says why, in a line", () => {
    const list = { "server/a.ts": { rules: [], why }, "server/b.ts": { rules: ["moduleCals"], why }, "server/c.ts": { rules: ["unasked"], why: "" }, "server/d.ts": { rules: ["moduleCalls"], why } } as never;
    const scripts = files({ "server/a.ts": "", "server/b.ts": "", "server/c.ts": blind, "server/d.ts": "" });
    expect(machineProblems({ files: scripts, list })).toEqual([
      `${LIST_FILE}'s entry for server/a.ts lets it off no rule: name the rules (unasked, moduleCalls, tests), or take the entry off.`,
      `${LIST_FILE}'s entry for server/b.ts names "moduleCals", which is no rule: the rules are unasked, moduleCalls, tests.`,
      `${LIST_FILE}'s entry for server/c.ts says no reason: give its \`why\`, in a line.`,
      `${LIST_FILE}'s entry for server/d.ts lets it off moduleCalls, a module's rule: the core runs its own programs, so take it off.`,
    ]);
  });
});

describe("the repository", () => {
  it("asks nothing of the machine but what its owners' lists let by", () => {
    expect(repositoryMachineProblems()).toEqual([]);
  });
});
