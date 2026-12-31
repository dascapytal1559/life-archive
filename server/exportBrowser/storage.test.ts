// The single-account move: even a download before the first browser start belongs on the private volume, never in
// a backed-up folder or through a link. The real mount and its lock are exercised separately on an encrypted image.
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { browserFolder, privateStorage } from "./storage.ts";

const scratch = () => mkdtempSync(join(tmpdir(), "browser-volume-"));
let root: string;
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

// The archive starts its phone route even if the browser cannot start. Only the job may prepare its storage.
it("looks up the phone route without opening the volume or creating a mistyped browser folder", () => {
  root = scratch();
  const data = join(root, "archive");
  const wrong = join(data, "browser");
  vi.stubEnv("LIFE_ARCHIVE_VOLUME", "12233344-4444-5555-6666-777777777777");
  vi.stubEnv("LIFE_ARCHIVE_DATA", data);
  vi.stubEnv("LIFE_ARCHIVE_BROWSER_FOLDER", wrong);
  expect(browserFolder(data)).toBe(wrong);
  expect(readdirSync(root)).toEqual([]);
});

it("keeps both destinations private and refuses a redirected download, an archive overlap and a missing parent", () => {
  root = scratch();
  const volume = { uuid: "unused", root };
  const data = join(root, "archive");
  mkdirSync(data);
  const browser = join(root, "browser");
  expect(privateStorage(volume, data, browser)).toBe(browser);
  for (const name of ["", "profile", "downloads"]) expect(statSync(join(browser, name)).mode & 0o777).toBe(0o700);
  expect(() => privateStorage(volume, data, data)).toThrow(/separate folder/);
  expect(() => privateStorage(volume, data, join(data, "browser"))).toThrow(/separate folder/);
  const downloads = join(browser, "downloads");
  chmodSync(downloads, 0o755);
  expect(() => privateStorage(volume, data, browser)).toThrow(/private folder/);
  renameSync(downloads, join(root, "other"));
  symlinkSync(data, downloads);
  expect(() => privateStorage(volume, data, browser)).toThrow(/private folder/);
  expect(readdirSync(data)).toEqual([]);
  const missing = join(root, "missing");
  expect(() => privateStorage({ ...volume, root: missing }, join(missing, "archive"), undefined)).toThrow();
  expect(readdirSync(root)).not.toContain("missing");
});
