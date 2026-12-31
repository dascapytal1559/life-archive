// The browser move must preserve the restrictions sealed with a login, even if the destination has broader settings.
import { expect, it } from "vitest";
import { newLockKeys } from "./remote/lock.ts";
import { openLogin, sealLogin } from "./remote/seal.ts";
import { reseal } from "./reseal.ts";

it("keeps the PIN bound to its site, page and dialog and only the new key opens the result", () => {
  const source = newLockKeys();
  const target = newLockKeys();
  const name = "messenger-pin";
  const sealed = sealLogin(name, {
    kind: "pin", origins: ["https://messages.example.org"], pages: ["^/restore$"], dialog: "^Enter PIN$", username: null, secret: "123456",
  }, source.publicKey);
  const result = reseal(name, sealed, source.privateKey, target.publicKey);
  expect(() => openLogin(name, result, source.privateKey)).toThrow();
  expect(() => openLogin("other", result, target.privateKey)).toThrow();
  expect(openLogin(name, result, target.privateKey)).toEqual({
    kind: "pin", origins: ["https://messages.example.org"], paths: [/^\/restore$/], dialog: /^Enter PIN$/, username: null, secret: "123456",
  });
});
