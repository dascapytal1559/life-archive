import { describe, expect, it } from "vitest";
import { listedAddresses, phoneOrigin } from "./hostNames.ts";

describe("the archive's origin from another device", () => {
  it("is https at the Tailscale name listed, and none when none is", () => {
    expect(phoneOrigin(["photos.example.com", "your-mac.tail1234.ts.net"])).toBe("https://your-mac.tail1234.ts.net");
    expect(phoneOrigin(["photos.example.com"])).toBeNull();
    expect(phoneOrigin([])).toBeNull();
  });

  // The owner's ask: links were built with no port, and led nowhere when Tailscale serves the archive on 8443.
  it("keeps the port the name is listed with", () => {
    expect(phoneOrigin(listedAddresses(" Your-Mac.tail1234.ts.net:8443 "))).toBe("https://your-mac.tail1234.ts.net:8443");
  });
});
