// The sign-ins of an archive on a locked volume (volume/signInsFile.ts), for moving them in from the Keychain of the Mac
// the archive ran on before (docs/locked-volume.md's "The sign-ins"):
//
//   npm run sign-ins                             which are kept, by service and name, never a value
//   npm run -s sign-ins -- put <service> <name>  keeps the value on its standard input, exactly as a Keychain keeps it
//                                                (what `security find-generic-password -w` prints)
//
// An archive with no locked volume keeps them in the Keychain, and this refuses.

import "./onPinnedNode.ts";
import "./onSettings.ts";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { onVolume } from "./dataHome.ts";
import { secretTexts } from "./keychain.ts";
import { signInsKept } from "./volume/signInsFile.ts";

const { positionals: [command, service, name, ...more] } = parseArgs({ allowPositionals: true });

try {
  const folders = onVolume();
  if (!folders) throw new Error("this archive is on no locked volume, so its sign-ins are in the Keychain");
  if (command === undefined) {
    for (const kept of signInsKept(folders.signIns)) console.log(`${kept.service}  ${kept.name}`);
  } else if (command === "put" && service && name && more.length === 0) {
    const value = (await text(process.stdin)).replace(/\n$/, "");
    if (value === "" || /\s/.test(value)) throw new Error("nothing was kept: give one value, with no space or line break, on standard input");
    await Effect.runPromise(secretTexts(service).write(name, value));
    console.log(`Kept ${service} ${name}.`);
  } else throw new Error("say put <service> <name>, with the value on standard input, or nothing to list what is kept");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
