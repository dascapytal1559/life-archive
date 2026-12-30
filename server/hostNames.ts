// The names LIFE_ARCHIVE_ALLOWED_HOSTS lists, and the way to the archive from another device they make. A name may carry
// a port, when what serves the archive on the tailnet does so on another port than https's own (Tailscale Serve on
// 8443): every link to the archive then needs it, though a name is admitted at any port (allowedHosts.ts).
//
// It reads no setting, so dataHome.ts can use it.

/** The list `value`, each entry as it is written: a name, or a name and its port. */
export const listedAddresses = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== "");

/** The archive's origin from another device: https at its Tailscale name (`<machine>.<tailnet>.ts.net`), the first listed that is one, at its port; null when none is. */
export function phoneOrigin(addresses: readonly string[]): string | null {
  const address = addresses.find((listed) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d{1,5})?$/i.test(listed));
  return address ? new URL(`https://${address}`).origin : null;
}
