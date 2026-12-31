// Move a local login directly between vaults. The new seals and checks of the old ones go over SSH on stdin. Neither command echoes
// arbitrary diagnostic text from the other end: a program on the path may include some of its input in an error.
import { createHash, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { run } from "../childProcess.ts";
import { archiveFolder } from "../dataHome.ts";
import { archiveSsh } from "../exportBrowser/ssh.ts";
import { whileArchiveOpen } from "../volume/onVolume.ts";
import { fingerprint } from "./remote/lock.ts";
import { openLogin, sealLogin } from "./remote/seal.ts";
import { acceptLocalLogins, localBridgeKey, localBridgeKeyFile, ruleOf, sealedFile, VaultRefused } from "./vault.ts";

const refused = () => new VaultRefused({ message: "could not transfer the named local logins; check the keys, rules and destination vault" });

function localSites(sites: string[]): string[] {
  const names = [...new Set(sites)].filter((name) => name !== "class-site");
  if (!names.length || names.some((name) => ruleOf(name).bridge !== "local")) throw refused();
  return names;
}

/** Keep the sealed policy, not the current settings: those may now permit other origins or pages. */
export function reseal(site: string, sealed: Buffer, from: string, to: string): Buffer {
  const login = openLogin(site, sealed, from);
  return sealLogin(site, {
    kind: login.kind, username: login.username, secret: login.secret, origins: login.origins,
    pages: login.paths.map((path) => path.source), ...(login.dialog ? { dialog: login.dialog.source } : {}),
  }, to);
}

export const prepareLocalKey = whileArchiveOpen(Effect.try({ try: () => {
  archiveFolder();
  localBridgeKey();
}, catch: refused }));

export const resealLogins = (host: string, keyFile: string, sites: string[]) => Effect.gen(function* () {
  const { args, names, input } = yield* Effect.try({ try: () => {
    const names = localSites(sites);
    const args = archiveSsh(host, "siteHost", ["receive-logins", ...names]);
    const to = readFileSync(keyFile, "utf8");
    if (!to.startsWith("-----BEGIN PUBLIC KEY-----")) throw refused();
    const key = createPublicKey(to);
    if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails?.modulusLength !== 4096) throw refused();
    const data = archiveFolder();
    const from = readFileSync(localBridgeKeyFile(), "utf8");
    const source = fingerprint(from);
    if (source === fingerprint(to)) throw refused();
    const input = [source, ...names.map((site) => {
      const previous = readFileSync(sealedFile(data, site));
      const hash = createHash("sha256").update(previous).digest("hex");
      return `${hash} ${reseal(site, previous, from, to).toString("base64")}`;
    })].join("\n");
    return { args, names, input };
  }, catch: refused });
  const answer = yield* run("ssh", args, { input }).pipe(Effect.mapError(refused));
  if (answer.stdout.trim() !== names.join("\n")) return yield* refused();
  console.log(names.join("\n"));
});

export const receiveLogins = (sites: string[]) => whileArchiveOpen(Effect.gen(function* () {
  const data = archiveFolder();
  const names = yield* Effect.try({ try: () => localSites(sites), catch: refused });
  const { source, seals } = yield* Effect.tryPromise({ try: async () => {
    if (process.stdin.isTTY) throw refused();
    let text = "";
    for await (const chunk of process.stdin) text += chunk;
    const [source, ...lines] = text.split("\n");
    if (!source || lines.length !== names.length) throw refused();
    const key = readFileSync(localBridgeKeyFile(), "utf8");
    if (fingerprint(key) !== fingerprint(localBridgeKey().publicKey) || source === fingerprint(key)) throw refused();
    const seals = names.map((site, i) => {
      const [previous, encoded] = lines[i]!.split(" ");
      if (!previous || !encoded) throw refused();
      const sealed = Buffer.from(encoded, "base64");
      openLogin(site, sealed, key);
      return { site, sealed, previous };
    });
    return { source, seals };
  }, catch: refused });
  yield* acceptLocalLogins(data, source, seals).pipe(Effect.catchCause(() => Effect.fail(refused())));
  console.log(names.join("\n"));
}));
