// The client names the serving checkout explicitly: a non-interactive ssh shell need not have the pinned Node on PATH.
import { isAbsolute } from "node:path";
import { ownArchiveSetting } from "../dataHome.ts";

const quote = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;

export function archiveSsh(host: string, entry: "exportBrowser" | "siteHost", words: string[]): string[] {
  const repo = ownArchiveSetting("LIFE_ARCHIVE_REMOTE_REPO");
  const node = ownArchiveSetting("LIFE_ARCHIVE_REMOTE_NODE");
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._@-]*$/.test(host) || !repo || !isAbsolute(repo) || !node || !isAbsolute(node)) {
    throw new Error("name an SSH alias and absolute LIFE_ARCHIVE_REMOTE_REPO and LIFE_ARCHIVE_REMOTE_NODE paths");
  }
  const command = [node, "--no-warnings", `server/${entry}/cli.ts`, ...words].map(quote).join(" ");
  return ["-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oForwardAgent=no", "-oConnectTimeout=15", "-oServerAliveInterval=10", "-oServerAliveCountMax=3", host, `cd ${quote(repo)} && exec ${command}`];
}
