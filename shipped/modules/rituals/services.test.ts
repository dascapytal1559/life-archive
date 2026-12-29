// Rituals' copy of the service it asks for (modules/rituals/services.ts), held to its offerer's declaration: JournalDays
// to the journal module's (modules/journal/services.ts). It must be one service with its original: the same key, which
// is the service's identity at run time, so the asker's tag finds what the offerer's provides; and the same shape,
// which the compiler holds, each tag assignable to the other and their shapes the same type, field for field, optional
// and readonly alike (their docs may differ).
//
// It holds only with the two modules side by side, so it is the shipped set's, not rituals': that module's own
// modules/rituals/server/journalTick.test.ts holds what it does with the service offered (a made-up one). The compiler
// is run on a file of its own in a temporary folder that imports both declarations by their paths, as
// shipped/modules/reconcile/services.test.ts does for that module's copies.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Context } from "../../../sdk/server.ts";
import { typecheck } from "../../../server/manager/typecheck.ts";
import { JournalDays } from "../../../modules/rituals/services.ts";

const OFFERER = fileURLToPath(new URL("../../../modules/journal/services.ts", import.meta.url));
const ASKER = fileURLToPath(new URL("../../../modules/rituals/services.ts", import.meta.url));

describe("the service rituals asks for", () => {
  it("is the service the journal declares: the same key, so rituals' tag finds what the journal's provides", async () => {
    const original = ((await import(OFFERER)) as Record<string, Context.Key<unknown, unknown>>).JournalDays!;
    expect(JournalDays.key).toBe(original.key);
    const offered = { made: "up" };
    expect(Context.get(Context.make(original, offered), JournalDays)).toBe(offered);
  });

  it("has the journal's shape, as the compiler holds it both ways", () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-service-copies-"));
    try {
      const file = join(folder, "copies.ts");
      writeFileSync(
        file,
        [
          "type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : \"JournalDays: the copy's shape is not its offerer's\";",
          `import type { JournalDays as Offered } from ${JSON.stringify(OFFERER)};`,
          `import type { JournalDays as Asked } from ${JSON.stringify(ASKER)};`,
          "export const asked = (offered: Offered): Asked => offered;",
          "export const offered = (asked: Asked): Offered => asked;",
          'export const same: Same<Offered["Service"], Asked["Service"]> = true;',
          "",
        ].join("\n"),
      );
      expect(typecheck({ files: [file] }).output).toBe("");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
