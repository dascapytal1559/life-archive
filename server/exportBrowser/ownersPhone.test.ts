// Whose devices a stop's page opens on (ownersPhone.ts), read from Tailscale's own answer. Intent, from what the owner
// approved: the page is for their phone, on their tailnet alone, so another person's phone, a computer or a server of
// theirs, or a machine that is not signed in as them opens none. The answer has the shape `tailscale status --json`
// gives (December 2026), with made-up devices at addresses set aside for examples: one in Tailscale's own range reads as
// a real device's to the privacy check.

import { expect, it } from "vitest";
import { phonesIn } from "./ownersPhone.ts";

const OWNER = 11;
const HOST = "archive.tail1234.ts.net";
const self = { OS: "macOS", UserID: OWNER, DNSName: `${HOST}.`, TailscaleIPs: ["192.0.2.1", "fd7a:115c:a1e0::1"] };
const phone = { OS: "iOS", UserID: OWNER, DNSName: "phone.tail1234.ts.net.", TailscaleIPs: ["192.0.2.7", "fd7a:115c:a1e0::7"] };
const others = {
  "someone else's phone, shared in": { ...phone, UserID: 12, TailscaleIPs: ["192.0.2.8"] },
  "the owner's other computer": { ...phone, OS: "linux", TailscaleIPs: ["192.0.2.9"] },
  "a phone that is a tag's, not a person's": { ...phone, Tags: ["tag:kiosk"], TailscaleIPs: ["192.0.2.10"] },
};

it("names the owner's own phones, and the archive's address as they open it", () => {
  expect(phonesIn({ Self: self, Peer: { phone, ...others } }, ["elsewhere.example", HOST])).toEqual({ origin: `https://${HOST}`, addresses: new Set(phone.TailscaleIPs) });
});

// Tailscale may serve the archive at a port other than https's own (docs/locked-volume.md): a link without it opens
// nothing of the archive's.
it("gives the archive's address with the port it is listed at", () => {
  expect(phonesIn({ Self: self, Peer: { phone } }, [`${HOST}:8443`])?.origin).toBe(`https://${HOST}:8443`);
});

it.each([
  ["no phone of the owner's is on the tailnet", { Self: self, Peer: others }, [HOST]],
  ["the machine is a tag's, so nobody's", { Self: { ...self, Tags: ["tag:server"] }, Peer: { phone } }, [HOST]],
  ["the archive answers to no name of this machine's", { Self: self, Peer: { phone } }, ["elsewhere.example"]],
  ["its answer names nobody", { Self: { ...self, UserID: undefined }, Peer: { phone: { ...phone, UserID: undefined } } }, [HOST]],
  ["Tailscale is signed out", { Self: { ...self, DNSName: "" }, Peer: null }, [HOST]],
])("names none when %s", (_, status, hosts) => expect(phonesIn(status, hosts)).toBeNull());
