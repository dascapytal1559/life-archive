// The tag a module's own page reads its address from is the one the core writes: friend map's page names it in its own
// code (it imports nothing of the server's), and the core in its own (server/modulePages.ts), so this holds the two to
// one name. A page that read another would fall back to its build's base, which is the console's once both are built
// together.

import { describe, expect, it } from "vitest";
import { MOUNT_META } from "../../modules/friend-map/page/src/mount.ts";
import { PAGE_MOUNT_META } from "../../server/modulePages.ts";

describe("the tag a page reads its address from", () => {
  it("is named the same by the core, which writes it, and by friend map's page, which reads it", () => {
    expect(MOUNT_META).toBe(PAGE_MOUNT_META);
    expect(PAGE_MOUNT_META).toBe("life-archive-page-mount");
  });
});
