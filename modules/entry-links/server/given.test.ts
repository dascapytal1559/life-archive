// A link as an agent hands it over (given.ts): its address kept as a browser writes it, his words and the page's title
// with only the whitespace around them taken off, and what cannot be kept refused, naming it, the call's links all or
// none.

import { describe, expect, it } from "vitest";
import { linksOf, MOST_LINKS, urlOf } from "./given.ts";

describe("a link's address", () => {
  it("is kept as a browser writes it", () => {
    expect(urlOf("  https://www.example.com/watch?v=made-up  ")).toEqual({ url: "https://www.example.com/watch?v=made-up" });
    expect(urlOf("HTTP://Example.org")).toEqual({ url: "http://example.org/" });
  });

  it("is refused when it is no web page's, or carries a name and password", () => {
    for (const given of ["javascript:alert(1)", "data:text/html,hi", "file:///etc/hosts", "mailto:someone@example.com", "ftp://example.com/x"]) expect(urlOf(given)).toHaveProperty("refused");
    expect(urlOf("www.example.com/no-scheme")).toEqual({ refused: expect.stringContaining("not a web address") });
    expect(urlOf("https://someone:secret@example.com/")).toEqual({ refused: expect.stringContaining("name and password") });
    expect(urlOf(`https://example.com/${"a".repeat(2100)}`)).toEqual({ refused: expect.stringContaining("at most 2048") });
  });

  it("is refused when whitespace or a control character is inside it, as two addresses run together", () => {
    for (const given of ["https://example.com/x\nhttps://example.org/y", "https://example.com/x\thttps://example.org/y", "https://example.com/a b", "https://example.com/a\u0000b"]) {
      expect(urlOf(given)).toEqual({ refused: expect.stringContaining("whitespace or a control character") });
    }
  });

  it("is refused when its path's parameters, query or fragment name a sign-in key, whatever its case", () => {
    const signedIn = [
      "https://shop.example.com/cart.do;jsessionid=MADEUP123?item=4",
      "https://example.com/a;v=2/b;Session_ID=made-up/c",
      "https://example.com/index.php;phpsessid=made-up",
      "https://example.com/j/123?pwd=made-up",
      "https://example.com/doc?X-Amz-Credential=a&X-Amz-Signature=b",
      "https://example.com/cb#access_token=made-up&token_type=bearer",
      "https://example.com/#/route?Token=made-up",
      "https://example.com/schedule#session=made-up",
      "https://example.com/file?Signature=made-up",
      "https://example.com/x?a=1&%70assword=made-up",
    ];
    for (const given of signedIn) expect(urlOf(given), given).toEqual({ refused: expect.stringContaining("sign-in key") });
    // The names services sign in with, however they are cased or joined.
    const names = ["password", "passwd", "pwd", "pass", "token", "access_token", "accessToken", "id_token", "refresh_token", "auth", "auth_token", "apikey", "api_key", "api-key", "key", "private_token", "jwt", "sessionid", "secret", "client_secret", "signature", "sig", "X-Amz-Signature", "X-Amz-Credential", "X-Goog-Signature",
      "x-api-key", "secret_key", "secretKey", "access_key", "accesskey", "private_key", "privatekey", "subscription-key", "subscriptionkey", "rlkey", "resourcekey", "jsessionid", "auth[token]", "token[]", "user[password]", "monkey", "PHPSESSID", "sessid", "sid", "session", "passcode", "otp", "pw", "credential", "credentials", "ticket", "hmac", "authorization", "Authorization", "authcode", "auth_code", "auth-code"];
    for (const name of names) expect(urlOf(`https://example.com/?${name}=made-up`), name).toEqual({ refused: expect.stringContaining("sign-in key") });
    for (const name of names) expect(urlOf(`https://example.com/?${name.toUpperCase()}=made-up`), name).toHaveProperty("refused");
  });

  it("keeps a plain address whose query names no sign-in key", () => {
    expect(urlOf("https://www.youtube.com/watch?v=made-up-id&t=42s")).toEqual({ url: "https://www.youtube.com/watch?v=made-up-id&t=42s" });
    expect(urlOf("https://example.com/search?passage=1&tokenizer=on#section-2")).toHaveProperty("url");
    expect(urlOf("https://example.com/token/api-key/cart.do;v=2;page=3?x=1")).toHaveProperty("url");
    // A part with no value carries no secret: a section's anchor, a bare flag.
    for (const given of ["https://example.com/docs/auth#credentials", "https://example.com/schedule#session", "https://example.com/guide#secret-key", "https://example.com/x?token&v=1", "https://example.com/a;session/b"]) {
      expect(urlOf(given), given).toEqual({ url: given });
    }
    expect(urlOf("https://example.com/list?v=1&t=2&list=made-up&q=keys&keyword=x&page=2&id=7&tokenizer=on&keys=a&sort[name]=asc&side=left&inside=1&code=made-up&pin=1&power=on&tickets=2")).toHaveProperty("url");
  });
});

describe("a call's links", () => {
  it("keep his words and the title as given, only the whitespace around them taken off, and none as null", () => {
    expect(linksOf([{ url: "https://example.com/a", caption: "  the talk we watched \n", title: " A made-up talk " }, { url: "https://example.org/b", caption: "   ", title: "" }])).toEqual({
      links: [
        { url: "https://example.com/a", caption: "the talk we watched", title: "A made-up talk" },
        { url: "https://example.org/b", caption: null, title: null },
      ],
    });
  });

  it("tell words left out (undefined, kept on a replay) from words given empty (null, taken off)", () => {
    const given = linksOf([{ url: "https://example.com/a" }, { url: "https://example.org/b", caption: "" }]);
    expect(given).toHaveProperty("links");
    const [left, emptied] = (given as { links: Array<{ caption: unknown; title: unknown }> }).links;
    expect(left!.caption).toBeUndefined();
    expect(left!.title).toBeUndefined();
    expect(emptied!.caption).toBeNull();
  });

  it("are refused whole, naming the one that cannot be kept", () => {
    expect(linksOf([{ url: "https://example.com/a" }, { url: "javascript:void(0)" }])).toEqual({ refused: expect.stringMatching(/^link 2: /) });
    expect(linksOf([{ url: "https://example.com/a", caption: "x".repeat(2001) }])).toEqual({ refused: expect.stringContaining("at most 2000") });
    expect(linksOf([{ url: "https://example.com/a", title: "x".repeat(501) }])).toEqual({ refused: expect.stringContaining("at most 500") });
    expect(linksOf([{ url: "https://example.com/a", caption: "\u0000x" }])).toEqual({ refused: expect.stringContaining("control character") });
    expect(linksOf([{ url: "https://example.com/a", title: "a\u001Fb" }])).toEqual({ refused: expect.stringContaining("control character") });
    expect(linksOf([{ url: "https://example.com/a" }, { url: "https://EXAMPLE.com/a" }])).toEqual({ refused: expect.stringContaining("link 2 is the same address") });
    expect(linksOf(Array.from({ length: MOST_LINKS + 1 }, (_, i) => ({ url: `https://example.com/${i}` })))).toEqual({ refused: expect.stringContaining(`at most ${MOST_LINKS}`) });
  });
});
