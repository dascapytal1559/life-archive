// The archive's one tab title (tabTitle.ts), written into an html: in place of its own, or into a head with none.

import { describe, expect, it } from "vitest";
import { ARCHIVE_TITLE, archiveTitle, withArchiveTitle } from "./tabTitle.ts";

describe("an html with the archive's title", () => {
  it("is the archive's title, Life Archive", () => {
    expect(ARCHIVE_TITLE).toBe("Life Archive");
  });

  it("takes the place of the html's own, and of any second one", () => {
    expect(withArchiveTitle('<html><head><meta charset="UTF-8" /><title lang="en">Daily · Habits · Life archive</title></head></html>')).toBe(
      '<html><head><meta charset="UTF-8" /><title>Life Archive</title></head></html>',
    );
    expect(withArchiveTitle("<head><title>One</title><TITLE>Two</TITLE >\n</head>")).toBe("<head><title>Life Archive</title>\n</head>");
  });

  it("goes at the end of a head that has none, and an html with no head is refused", () => {
    expect(withArchiveTitle('<html><head>\n    <meta charset="UTF-8" />\n  </head><body></body></html>')).toBe(
      '<html><head>\n    <meta charset="UTF-8" />\n  <title>Life Archive</title>\n  </head><body></body></html>',
    );
    expect(() => withArchiveTitle("<p>no head</p>")).toThrow(/no <\/head>/);
  });
});

describe("the plugin", () => {
  type Titled = { transformIndexHtml: { order: string; handler: (html: string, context: { filename: string }) => string | undefined } };
  const html = "<head><title>Pond</title></head>";

  it("titles every html, or, told which, those alone", () => {
    const every = archiveTitle() as unknown as Titled;
    expect(every.transformIndexHtml.handler(html, { filename: "/made-up/viewer/index.html" })).toBe("<head><title>Life Archive</title></head>");
    const some = archiveTitle((file) => file.endsWith("/viewer/index.html")) as unknown as Titled;
    expect(some.transformIndexHtml.handler(html, { filename: "/made-up/viewer/index.html" })).toBe("<head><title>Life Archive</title></head>");
    expect(some.transformIndexHtml.handler(html, { filename: "/made-up/pond/page/demo/index.html" })).toBeUndefined();
  });
});
