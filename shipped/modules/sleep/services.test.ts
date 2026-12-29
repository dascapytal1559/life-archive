// The sleep module's copy of the service it asks for (modules/sleep/services.ts), held to its offerer's declaration:
// SentMessages to friend map's (modules/friend-map/services.ts). The two must be one service: the same key, which is the
// service's identity at run time, so the asker's tag finds what the offerer's provides; and the same shape, which the
// compiler holds, each tag assignable to the other and their shapes the same type, field for field, optional and
// readonly alike (their docs may differ). A copy that drifted would leave messages out of the Sleep page's flags, saying
// nothing (docs/modules.md's "The seams" asks for this test of every copy).
//
// It holds only with the two modules side by side, so it is the shipped set's: each module's own tests hold what it
// does (modules/sleep/server/activity.test.ts, modules/friend-map/server/sentMessages.test.ts).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Context } from "../../../sdk/server.ts";
import { typecheck } from "../../../server/manager/typecheck.ts";
import { SentMessages } from "../../../modules/sleep/services.ts";

/** A service this module asks for: its name, the module that offers it, and the asker's tag. */
interface Copy {
  readonly name: string;
  readonly offerer: string;
  readonly tag: Context.Key<unknown, unknown>;
}

const COPIES: readonly Copy[] = [
  { name: "SentMessages", offerer: "friend-map", tag: SentMessages },
];

/** The file that declares what `id` offers, by its place under modules/. */
const declaration = (id: string) => fileURLToPath(new URL(`../../../modules/${id}/services.ts`, import.meta.url));

const ASKER = fileURLToPath(new URL("../../../modules/sleep/services.ts", import.meta.url));

/**
 * What the compiler says of each copy against its original: nothing while each tag is assignable to the other and
 * their shapes are the same type. One run of the repository's own compiler (server/manager/typecheck.ts), on a file of
 * its own in a temporary folder.
 */
function compilerOn(copies: readonly Copy[]): string {
  const folder = mkdtempSync(join(tmpdir(), "life-archive-sleep-service-copies-"));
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

describe("the service the sleep module asks for", () => {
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
