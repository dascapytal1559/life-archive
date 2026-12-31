// The owner's phones on their tailnet, as Tailscale on this machine names them: who a stop's page (ownerStop.ts,
// server/archive/stop.ts) opens for. The page's link passes through whatever relays the archive's notes, an agent
// perhaps, so the link alone opens nothing: a request must also come from a phone or tablet signed in to Tailscale as
// this machine is.
//
// Tailscale Serve hands a tailnet's request on with the device it came from in X-Forwarded-For, which it sets itself, over
// whatever was sent (https://tailscale.com/kb/1312/serve). A request that reached this server any other way carries
// none, and one from this machine carries this machine's own address: neither is a phone's. A program on this machine
// that sets out to forge the header is not kept out, as it is not kept out of the browser itself (fence.ts).
//
// A machine whose Tailscale is signed out, absent or signed in as a tag rather than a person has no phone to name: a stop is then
// finished in the browser's own window.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { promisify } from "node:util";
import { envSetting } from "../dataHome.ts";
import { listedAddresses, phoneOrigin } from "../hostNames.ts";

/** Where Tailscale's command is: a Linux package's, then a Mac's (its own link, Homebrew's, the app's). */
const COMMANDS = ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];
const ASK_MS = 5000;
/** How long an answer of Tailscale's is used again: a stop's page asks for its state all the while it is open. */
const KEEP_MS = 30_000;

export interface OwnersPhones {
  /** The archive's address as a phone opens it. */
  readonly origin: string;
  /** Each phone's own addresses on the tailnet. */
  readonly addresses: ReadonlySet<string>;
}

interface Device {
  readonly OS?: string;
  readonly UserID?: number;
  readonly Tags?: readonly string[] | null;
  readonly DNSName?: string;
  readonly TailscaleIPs?: readonly string[] | null;
}

/** The phones `status` (Tailscale's `status --json`) names, and this machine's address among those `listed`, at its port there; null when either is missing. */
export function phonesIn(status: { readonly Self?: Device; readonly Peer?: Readonly<Record<string, Device>> | null }, listed: readonly string[]): OwnersPhones | null {
  const self = status.Self;
  const name = self?.DNSName?.replace(/\.$/, "").toLowerCase();
  // An answer that names no person makes everyone it lists the same one.
  if (!self?.UserID || self.Tags?.length) return null;
  const origin = phoneOrigin(listed.filter((address) => address.replace(/:\d+$/, "") === name));
  const addresses = Object.values(status.Peer ?? {})
    .filter((device) => device.UserID === self.UserID && !device.Tags?.length && /^(?:ios|android)$/i.test(device.OS ?? ""))
    .flatMap((device) => device.TailscaleIPs ?? []);
  return origin && addresses.length > 0 ? { origin, addresses: new Set(addresses) } : null;
}

let kept: { readonly at: number; readonly phones: Promise<OwnersPhones | null> } | null = null;

/** The owner's phones now; null when Tailscale names none, or does not answer. */
export function ownersPhones(): Promise<OwnersPhones | null> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.phones;
  const ask = async () => {
    const command = COMMANDS.find((path) => existsSync(path));
    if (!command) return null;
    try {
      const { stdout } = await promisify(execFile)(command, ["status", "--json"], { timeout: ASK_MS, maxBuffer: 16 * 1024 * 1024 });
      return phonesIn(JSON.parse(stdout) as Parameters<typeof phonesIn>[0], listedAddresses(envSetting("LIFE_ARCHIVE_ALLOWED_HOSTS")));
    } catch {
      return null;
    }
  };
  kept = { at: Date.now(), phones: ask() };
  return kept.phones;
}

/** Whether `request` came through Tailscale Serve from one of `phones`, to the archive's own name. */
export const fromPhone = (request: IncomingMessage, phones: OwnersPhones | null): boolean => {
  const from = request.headers["x-forwarded-for"];
  return phones !== null && typeof from === "string" && phones.addresses.has(from.trim()) && `https://${request.headers.host?.toLowerCase()}` === phones.origin;
};
