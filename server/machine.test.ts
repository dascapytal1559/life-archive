// The machine in the words and places of its system (machine.ts): macOS's, else Linux's.

import { describe, expect, it } from "vitest";
import { logFolder, stopServerCommand, thisMachine } from "./machine.ts";

describe("the machine the archive runs on", () => {
  it("is this Mac on macOS, and this computer elsewhere", () => {
    expect(thisMachine("darwin")).toBe("this Mac");
    expect(thisMachine("linux")).toBe("this computer");
  });

  it("keeps its logs where its system keeps a user's: ~/Library/Logs on macOS, the XDG state folder elsewhere", () => {
    expect(logFolder("darwin", { XDG_STATE_HOME: "/made-up/state" }, "/home/sample")).toBe("/home/sample/Library/Logs/LifeArchive");
    expect(logFolder("linux", {}, "/home/sample")).toBe("/home/sample/.local/state/life-archive/logs");
    expect(logFolder("linux", { XDG_STATE_HOME: "/made-up/state" }, "/home/sample")).toBe("/made-up/state/life-archive/logs");
    // A relative one is no XDG folder (the specification ignores it).
    expect(logFolder("linux", { XDG_STATE_HOME: "state" }, "/home/sample")).toBe("/home/sample/.local/state/life-archive/logs");
  });

  it("stops the server run as a service by its system's own service manager", () => {
    expect(stopServerCommand("darwin")).toBe("launchctl bootout gui/$(id -u)/local.life-archive");
    expect(stopServerCommand("linux")).toBe("systemctl --user stop life-archive");
  });
});
