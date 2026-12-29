// The day reconcile's copies of the services it asks for (modules/reconcile/services.ts), held to their offerers'
// declarations: JournalDays to the journal module's (modules/journal/services.ts), LogbookEntries to the logbook's
// (modules/logbook/services.ts), ExerciseSessions to the exercise module's (modules/exercise/services.ts),
// PhotoPictures and PhotoPlaces to the photos module's (modules/photos/services.ts), DayPlans to the plans module's
// (modules/plans/services.ts) and WalksAndRides to the location history's (modules/location-history/services.ts). Each must be one service with its original: the same key, which is the service's
// identity at run time, so the asker's tag finds what the offerer's provides; and the same shape, which the compiler
// holds, each tag assignable to the other and their shapes the same type, field for field, optional and readonly alike
// (their docs may differ).
//
// It holds only with the modules side by side, so it is the shipped set's, not the reconcile's: that module's own tests
// (modules/reconcile/server/run.test.ts and runPlans.test.ts) hold what a run does with each service offered (a made-up
// one) and without. The compiler is run on a file of its own in a temporary folder that imports both declarations by
// their paths, as shipped/modules/location-history/services.test.ts does for that module's copy.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Context } from "../../../sdk/server.ts";
import { typecheck } from "../../../server/manager/typecheck.ts";
import { DayPlans, ExerciseSessions, JournalDays, LogbookEntries, PhotoPictures, PhotoPlaces, WalksAndRides } from "../../../modules/reconcile/services.ts";

/** A service this module asks for: its name, the module that offers it, and the asker's tag. */
interface Copy {
  readonly name: string;
  readonly offerer: string;
  readonly tag: Context.Key<unknown, unknown>;
}

const COPIES: readonly Copy[] = [
  { name: "JournalDays", offerer: "journal", tag: JournalDays },
  { name: "LogbookEntries", offerer: "logbook", tag: LogbookEntries },
  { name: "ExerciseSessions", offerer: "exercise", tag: ExerciseSessions },
  { name: "PhotoPictures", offerer: "photos", tag: PhotoPictures },
  { name: "PhotoPlaces", offerer: "photos", tag: PhotoPlaces },
  { name: "DayPlans", offerer: "plans", tag: DayPlans },
  { name: "WalksAndRides", offerer: "location-history", tag: WalksAndRides },
];

/** The file that declares what `id` offers, by its place under modules/. */
const declaration = (id: string) => fileURLToPath(new URL(`../../../modules/${id}/services.ts`, import.meta.url));

const ASKER = fileURLToPath(new URL("../../../modules/reconcile/services.ts", import.meta.url));

/**
 * What the compiler says of each copy against its original: nothing while each tag is assignable to the other and
 * their shapes are the same type. One run of the repository's own compiler (server/manager/typecheck.ts), on a file of
 * its own in a temporary folder.
 */
function compilerOn(copies: readonly Copy[]): string {
  const folder = mkdtempSync(join(tmpdir(), "life-archive-service-copies-"));
  try {
    const lines = [
      // True when A and B are the same type (every field, its optionality and readonly); else the words a failure shows.
      "type Same<A, B, Name extends string> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : `${Name}: the copy's shape is not its offerer's`;",
      ...copies.flatMap(({ name, offerer }) => [
        `import type { ${name} as Offered${name} } from ${JSON.stringify(declaration(offerer))};`,
        `import type { ${name} as Asked${name} } from ${JSON.stringify(ASKER)};`,
        `export const ${name}Asked = (offered: Offered${name}): Asked${name} => offered;`,
        `export const ${name}Offered = (asked: Asked${name}): Offered${name} => asked;`,
        `export const ${name}Same: Same<Offered${name}["Service"], Asked${name}["Service"], ${JSON.stringify(name)}> = true;`,
      ]),
    ];
    const file = join(folder, "copies.ts");
    writeFileSync(file, `${lines.join("\n")}\n`);
    return typecheck({ files: [file] }).output;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe("the services the day reconcile asks for", () => {
  it("is the service its offerer declares: the same key, so the asker's tag finds what the offerer's provides", async () => {
    for (const { name, offerer, tag } of COPIES) {
      const original = ((await import(declaration(offerer))) as Record<string, Context.Key<unknown, unknown>>)[name]!;
      expect([name, tag.key]).toEqual([name, original.key]);
      const offered = { made: "up" };
      expect([name, Context.get(Context.make(original, offered), tag)]).toEqual([name, offered]);
    }
  });

  it("has its offerer's shape, as the compiler holds it both ways", () => {
    expect(compilerOn(COPIES)).toBe("");
  });
});
