// The documents written from the code: docs/privacy.md from the privacy policy (server/privacy/policy.ts, with the
// lines of each first-party module in the checkout; privacyDoc.ts), MODULES.md, the registry of modules, from each such
// module's manifest (server/modules/registry.ts; registryDoc.ts), and each such module's own (sdk/server.ts's
// `documents`: friend map's platforms, in its own docs/, from its connectors' manifests; one under the module's own
// place is written in the module's folder, claims.ts's documentFile). shipped/tools/docs/docs.test.ts fails while any
// is not what this writes. The first-party modules are those .gitignore names (server/modules/installed.ts); a private module, which it does not name, is never in the
// documents, nor a module kept beside the checkout. So they are the same in every checkout that has every first-party
// module, and where one is absent the command writes nothing and says
// which (absentFirstParty), since the documents would lose its lines.
//   npm run docs

import "../../server/onSettings.ts";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ModulePrivacy } from "../../sdk/server.ts";
import { REPO } from "../../server/dataHome.ts";
import { documentFile } from "../../server/modules/claims.ts";
import { absentFirstParty, FIRST_PARTY_FILE } from "../../server/modules/installed.ts";
import { FIRST_PARTY_ONLY, installedPrivacy, loadModules } from "../../server/modules/loader.ts";
import { firstPartyRegistry } from "../../server/modules/registry.ts";
import { privacyMarkdown } from "./privacyDoc.ts";
import { registryMarkdown } from "./registryDoc.ts";

/** The environment that holds a load to the first-party modules in the checkout's own modules/ (it fails closed: installed.ts's FIRST_PARTY_ONLY). */
const FIRST_PARTY = { [FIRST_PARTY_ONLY]: "1" };

/** Each written document, from the repository's root, with what it holds, given the first-party modules' privacy lines: the core's, then each first-party module's own. */
export async function writtenDocs(root = REPO): Promise<Array<{ file: string; text: (modules: readonly ModulePrivacy[]) => string }>> {
  const { on } = await loadModules({ root, all: true, env: FIRST_PARTY });
  const docs = [
    { by: "the core", file: "docs/privacy.md", text: privacyMarkdown },
    { by: "the core", file: "MODULES.md", text: () => registryMarkdown(firstPartyRegistry(root)) },
    ...on.flatMap((m) => (m.definition.documents ?? []).map((doc) => ({ by: `the ${m.id} module`, file: documentFile(m, doc.file, root), text: () => doc.text() }))),
  ];
  // One writer a file: the modules are loaded here whether on or off, with no claims judged (server/modules/claims.ts
  // judges them where the modules run), so a second writer of a file is refused here, or the last would win unseen.
  for (const [at, doc] of docs.entries()) {
    const first = docs.slice(0, at).find((earlier) => earlier.file === doc.file);
    if (first) throw new Error(`${doc.file} is written by ${first.by} and by ${doc.by}: a written document has one writer`);
  }
  return docs.map(({ file, text }) => ({ file, text }));
}

/** The privacy lines the documents hold: every first-party module's in the checkout, switched off or not, as they say what the archive may hold. */
export const documentedPrivacy = (root = REPO): Promise<ModulePrivacy[]> => installedPrivacy({ root, env: FIRST_PARTY });

/** Why the documents of the checkout at `root` are not written, or null: a first-party module that is absent, whose lines they would lose. */
export function unwrittenWhy(root = REPO): string | null {
  const absent = absentFirstParty(root);
  if (absent.length === 0) return null;
  const one = absent.length === 1;
  return `Nothing written: ${absent.join(", ")} ${one ? "is a first-party module" : "are first-party modules"} (${FIRST_PARTY_FILE}) not in this checkout, and the documents hold every first-party module's lines. Put ${one ? "it" : "them"} in modules/ first.`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const refused = unwrittenWhy();
  if (refused) {
    console.error(refused);
    process.exit(1);
  }
  const modules = await documentedPrivacy();
  for (const { file, text } of await writtenDocs()) {
    await writeFile(join(REPO, file), text(modules));
    console.log(`Wrote ${file}`);
  }
}
