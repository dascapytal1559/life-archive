// The resolvers a site host's containers ask for names (docs/site-host.md): public ones the owner names once at deploy
// (npm run site-host -- deploy ... --resolvers), kept on the host as the resolv.conf its gate mounts, never the host's
// own resolver, which would answer for the tailnet's names too. Docker's own resolver for a network of its own cannot
// be reached under gVisor, so the container is given the file whole. No address is kept here: they are the owner's
// choice, and this repository holds no address of any kind (its privacy check refuses one).

import { isIP } from "node:net";

/** The addresses in `named` (a comma-separated list), or why they cannot be used. */
export function readResolvers(named: string): { addresses: string[] } | { problem: string } {
  const addresses = named.split(",").map((one) => one.trim()).filter(Boolean);
  if (addresses.length === 0) return { problem: "--resolvers names no address" };
  if (addresses.length > 3) return { problem: "--resolvers names more than three addresses, the most a resolv.conf asks" };
  const wrong = addresses.filter((one) => isIP(one) === 0);
  if (wrong.length > 0) return { problem: `--resolvers takes addresses, not ${wrong.map((one) => JSON.stringify(one.slice(0, 40))).join(", ")}` };
  return { addresses };
}

/**
 * The resolv.conf for `addresses`: a reply lost is asked again after 2 s, three times over them, each query on a socket
 * of its own, so a site's time (8 s for a preview) is never spent waiting on one lost packet.
 */
export const resolvConf = (addresses: readonly string[]): string =>
  [
    "# The site-visits containers' resolvers (gate.sh mounts this), named at deploy: public ones, never the host's.",
    ...addresses.map((address) => `nameserver ${address}`),
    "options edns0 timeout:2 attempts:3 rotate single-request-reopen",
    "",
  ].join("\n");
