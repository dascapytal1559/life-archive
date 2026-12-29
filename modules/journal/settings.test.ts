import { describe, expect, it } from "vitest";
import { settings, SettingsProblem, type Settings } from "life-archive/sdk/server.ts";
import journal from "./module.ts";
import { arrivalFrom, DEFAULT_VAULT_FOLDER, journalSettings, vaultFolder } from "./settings.ts";

/** The testing settings with the journal's section as given: what the core hands it once a settings.json is read (server/settings.test.ts refuses the key it had before it was the module's). */
const withJournal = (section: unknown): Settings => ({ ...settings(), moduleSettings: section === undefined ? {} : { journal: section } });

describe("the journal's settings", () => {
  it("give the vault's folder as the core's `vault.folder` gave it: as set, else Vault", () => {
    expect(vaultFolder(withJournal({ vault: { folder: "Notes/Vault" } }))).toBe("Notes/Vault");
    expect(vaultFolder(withJournal(undefined))).toBe("Vault");
    expect(vaultFolder(withJournal({ vault: {} }))).toBe(DEFAULT_VAULT_FOLDER);
    expect(DEFAULT_VAULT_FOLDER).toBe("Vault");
  });

  it("read the vault beside the recordings' kinds, losing neither, and refuse a key they do not know", () => {
    const recordingKinds = { people: ["Riley"], longSeconds: 1800 };
    expect(journalSettings(withJournal({ recordingKinds, vault: { folder: "Notes" } }))).toEqual({ recordingKinds, vault: { folder: "Notes" } });
    expect(() => journalSettings(withJournal({ vault: { folders: "Notes" } }))).toThrow(SettingsProblem);
  });

  it("begin the night at 18:00 unless they say, and refuse a time that is not a wall clock", () => {
    expect(arrivalFrom(withJournal(undefined))).toBe("18:00");
    expect(arrivalFrom(withJournal({ transcribeOnArrivalFrom: "21:30" }))).toBe("21:30");
    expect(arrivalFrom(withJournal({ transcribeOnArrivalFrom: "06:00" }))).toBe("06:00");
    for (const wrong of ["9pm", "24:00", "7:30", "21:60"]) {
      expect(() => arrivalFrom(withJournal({ transcribeOnArrivalFrom: wrong }))).toThrow(SettingsProblem);
    }
  });

  it("leave the vault to the NAS backup as any folder of the archive's folder: nothing kept elsewhere, so it is taken", () => {
    expect(journal.backup).toBeUndefined();
  });
});
