// An encrypted iPhone backup (iphoneBackup.ts, backupCrypto.ts), made up whole with a made-up password: its keys, its
// Manifest.db and each file decrypted as they come out in a work folder in the archive's own folder, the call history
// taken out of it, and the password's keeping (backupPassword.ts, backupPasswordCommand.ts). The crypto and the
// property list reader are held to answers worked out apart from them: RFC 3394's own test vector, a made-up keybag
// whose class key was wrapped by an RFC 3394 written from the RFC (Python and openssl's AES, once), and property lists
// macOS's plutil wrote (../fixtures/plutilPlists.ts).

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect } from "effect";
import { memoryStore } from "life-archive/sdk/server.ts";
import { writeBinaryPlist } from "../fixtures/binaryPlist.ts";
import { statusPlist, writeIphoneBackupFixture } from "../fixtures/iphoneBackup.ts";
import { PLUTIL_LARGE, PLUTIL_SMALL } from "../fixtures/plutilPlists.ts";
import { WC_ACCOUNT, WC_PEOPLE } from "../fixtures/wechat.ts";
import { parseKeybag, unlockKeybag, unwrapKey, WrongBackupPassword } from "./backupCrypto.ts";
import { backupPassword, NoSavedBackupPassword, PASSWORD_NAME } from "./backupPassword.ts";
import { checkBackup, checkLines, savePassword } from "./backupPasswordCommand.ts";
import { PlistUid, readBinaryPlist } from "./binaryPlist.ts";
import { extractCalls, extractedLines, IPHONE_CALLS_FOLDER } from "./call-history/extract.ts";
import { BackupNeedsPassword } from "./iphoneBackup.ts";
import { takeFromBackup } from "./takeFromBackup.ts";
import { extractWeChat } from "./wechat-ios/extract.ts";
import { workFolders } from "./workFolder.ts";
import { mediaFolder } from "../mediaStore.ts";
import { createHash } from "node:crypto";

const PASSWORD = "made-up backup words";
const TAKEN = "2026-12-08T09:00:42Z";
const md5 = (text: string) => createHash("md5").update(text).digest("hex");
const given = (password: string) => async () => password;

let dir: string;
/** The testing archive's folder, where a backup is opened. */
let dataDir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "friend-map-encrypted-"));
  dataDir = join(dir, "data");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

let apps = 0;
/** A made-up backup in dir/backup, its WeChat made afresh beside it each time. */
const backup = (options: { password?: string; protectionClass?: number } = { password: PASSWORD }) =>
  writeIphoneBackupFixture(join(dir, "backup"), join(dir, `app-${++apps}`), TAKEN, options);

describe("known answers", () => {
  it("unwraps RFC 3394's own 256-bit key with a 256-bit key (its section 4.6), and refuses the wrong key", () => {
    const kek = Buffer.from("000102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F", "hex");
    const wrapped = Buffer.from("28C9F404C4B810F4CBCCB35CFB87F8263F5786E2D80ED326CBC7F0E71A99F43BFB988B9B7A02DD21", "hex");
    expect(unwrapKey(kek, wrapped)?.toString("hex").toUpperCase()).toBe("00112233445566778899AABBCCDDEEFF000102030405060708090A0B0C0D0E0F");
    expect(unwrapKey(Buffer.alloc(32), wrapped)).toBeNull();
  });

  it("opens a made-up keybag with its password: PBKDF2-SHA256 over DPSL, then PBKDF2-SHA1 over SALT, unwraps its class key", async () => {
    // SALT 01..14 (20 bytes), ITER 3, DPSL 21..34, DPIC 2; class 3's key 40..5f wrapped (WRAP 2) with the password's
    // key, and class 5's (WRAP 1) only the device opens.
    const keybag = Buffer.from(
      "5645525300000004000000045459504500000004000000015555494400000010a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0575241500000000400000000" +
      "53414c54000000140102030405060708090a0b0c0d0e0f10111213144954455200000004000000034450575400000004000000014450494300000004" +
      "000000024450534c000000142122232425262728292a2b2c2d2e2f30313233345555494400000010b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3434c4153" +
      "0000000400000003575241500000000400000002" + "4b545950000000040000000057504b5900000028974108d6bc8c7233952c29d356ea3be0ccaaa971e706ec942419" +
      "2420dfeb162df093b08ded18b9265555494400000010b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5434c415300000004000000055752415000000004000000" +
      "014b545950000000040000000057504b590000002855555555555555555555555555555555555555555555555555555555555555555555555555555555",
      "hex",
    );
    const opened = await unlockKeybag(parseKeybag(keybag), "made-up keybag words");
    expect([...opened.entries()].map(([clas, key]) => [clas, key.toString("hex")])).toEqual([[3, "404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f"]]);
    await expect(unlockKeybag(parseKeybag(keybag), "made-up keybag word")).rejects.toThrow(WrongBackupPassword);
  });

  it("reads property lists plutil wrote: 1- and 2-byte references and offsets, integers of 1 to 8 bytes, long and UTF-16 strings", () => {
    // The trailer says what each was written with (Apple's CFBinaryPList.c: its offsets' size, then its references').
    expect([...PLUTIL_SMALL.subarray(-26, -24)]).toEqual([1, 1]);
    expect([...PLUTIL_LARGE.subarray(-26, -24)]).toEqual([2, 2]);
    expect(readBinaryPlist(PLUTIL_SMALL)).toEqual({ count: 200, word: "made-up", list: [1, "two"] });
    const large = readBinaryPlist(PLUTIL_LARGE) as Record<string, unknown>;
    expect(large).toEqual({
      small: 7, medium: 300, large: 70000, negative: -2, word: "made-up", longer: "a made-up string past fourteen", accented: "naïve café",
      when: new Date("2026-12-08T09:00:42Z"), data: Buffer.from([1, 2, 3]), on: true, off: false, ratio: 0.5,
      list: Array.from({ length: 300 }, (_, i) => 1000 + i),
    });
  });
});

describe("a binary property list", () => {
  it("reads what one holds: dictionaries, arrays, numbers, dates, data, strings and UIDs", () => {
    const value = { name: "Ada Sample", 名: "made-up", count: 42, big: 2n ** 40n, ratio: 0.5, on: true, none: null, when: new Date("2026-12-08T09:00:42Z"), data: Buffer.from([1, 2, 3]), list: [1, "two"], uid: new PlistUid(7) };
    const read = readBinaryPlist(writeBinaryPlist(value)) as Record<string, unknown>;
    expect(read).toMatchObject({ name: "Ada Sample", 名: "made-up", count: 42, ratio: 0.5, on: true, none: null, list: [1, "two"] });
    expect(Number(read.big)).toBe(2 ** 40);
    expect((read.when as Date).toISOString()).toBe("2026-12-08T09:00:42.000Z");
    expect(read.data).toEqual(Buffer.from([1, 2, 3]));
    expect((read.uid as PlistUid).uid).toBe(7);
  });
});

describe("an encrypted backup", () => {
  it("gives WeChat's files out decrypted, as an unencrypted backup gives them, with its password", async () => {
    const result = await extractWeChat(await backup(), dataDir, { password: given(PASSWORD) });
    expect(result).toMatchObject({ accounts: [WC_ACCOUNT], counts: { DB: 4, Img: 6, Audio: 2, Video: 1, OpenData: 2 }, missing: 1, unfinished: 0 });
    const picture = join("Documents", WC_ACCOUNT, "Img", md5(WC_PEOPLE.ada.id), "3.pic_hd");
    expect(await readFile(join(result.folder, picture))).toEqual(await readFile(join(dir, `app-${apps}`, picture)));
    // A database comes out whole, and opens.
    const contacts = new DatabaseSync(join(result.folder, "Documents", WC_ACCOUNT, "DB", "WCDB_Contact.sqlite"), { readOnly: true });
    expect(contacts.prepare("SELECT count(*) AS n FROM sqlite_master").get()).toMatchObject({ n: expect.any(Number) });
    contacts.close();
  });

  it("opens files of each protection class", async () => {
    for (const protectionClass of [1, 2, 4]) {
      await rm(dataDir, { recursive: true, force: true });
      await rm(join(dir, "backup"), { recursive: true, force: true });
      const result = await extractWeChat(await backup({ password: PASSWORD, protectionClass }), dataDir, { password: given(PASSWORD) });
      expect(result.counts.DB, `class ${protectionClass}`).toBe(4);
    }
  });

  it("asks for the password only when it is encrypted, and refuses one that does not open it", async () => {
    const folder = await backup();
    await expect(extractWeChat(folder, dataDir)).rejects.toThrow(BackupNeedsPassword);
    await expect(extractWeChat(folder, dataDir, { password: given("not the made-up words") })).rejects.toThrow(WrongBackupPassword);
    let asked = 0;
    await rm(folder, { recursive: true });
    const plain = await backup({});
    await extractWeChat(plain, dataDir, { password: async () => (asked++, PASSWORD) });
    expect(asked).toBe(0);
  });

  it("gives the phone's call history out of it into calls/iphone/<the day it was taken>/, counting its calls by app; an unencrypted one holds none", async () => {
    const folder = join(dataDir, "platform-exports", IPHONE_CALLS_FOLDER, "2026-12-08");
    const result = await extractCalls(await backup(), dataDir, { password: given(PASSWORD) });
    expect(result).toMatchObject({ kind: "copied", folder });
    if (result.kind !== "copied") throw new Error("not copied");
    expect(result.profile).toMatchObject({ calls: 18, from: "2026-03-01", to: "2026-03-21" });
    expect(result.profile.byApp).toEqual({ "com.apple.Telephony": 10, "com.apple.FaceTime": 3, "com.hammerandchisel.discord": 2, "com.example.walkie": 1, "com.facebook.Messenger": 1, "net.whatsapp.WhatsApp": 1 });
    const db = new DatabaseSync(join(result.folder, "CallHistory.storedata"), { readOnly: true });
    expect(db.prepare("SELECT count(*) AS n FROM ZCALLRECORD").get()).toEqual({ n: 18 });
    db.close();
    expect(extractedLines(result)[0]).toBe(`Call history: 18 calls, 2026-03-01 to 2026-03-21, into ${result.folder}`);
    // That day's folder is never written over: it is said to be there.
    const again = await extractCalls(join(dir, "backup"), dataDir, { password: given(PASSWORD) });
    expect(again).toEqual({ kind: "there", folder });
    expect(extractedLines(again)).toEqual([`${folder} is already there, so the call history was not copied again: it is never written over.`]);

    await rm(join(dir, "backup"), { recursive: true });
    expect(await extractCalls(await backup({}), dataDir)).toEqual({ kind: "unencrypted" });
  });

  it("is worked on in the archive's own folder, never the system's: its work folder gone after, and one a stopped run left gone at the next", async () => {
    const work = workFolders(mediaFolder(dataDir));
    expect(work.startsWith(join(dataDir, ""))).toBe(true);
    await mkdir(work, { recursive: true });
    // A run that stopped (its process has ended) left its folder, a run still going (this test's parent) its own.
    const stopped = join(work, `iphone-backup-${spawnSync(process.execPath, ["-e", ""]).pid}-made-up`);
    const going = join(work, `iphone-backup-${process.ppid}-made-up`);
    for (const left of [stopped, going]) await mkdir(left);
    await extractCalls(await backup(), dataDir, { password: given(PASSWORD) });
    expect(await readdir(work)).toEqual([`iphone-backup-${process.ppid}-made-up`]);
  });
});

describe("take-from-backup", () => {
  it("takes the files of a domain whose path matches, at their own paths, from an encrypted backup", async () => {
    const into = join(dir, "taken");
    const taken = await takeFromBackup(await backup(), "AppDomain-com.tencent.xin", `Documents/${WC_ACCOUNT}/DB/%`, into, dataDir, { password: given(PASSWORD) });
    expect(taken).toMatchObject({ files: 4, missing: 0 });
    const contacts = join("Documents", WC_ACCOUNT, "DB", "WCDB_Contact.sqlite");
    expect(await readFile(join(into, contacts))).toEqual(await readFile(join(dir, `app-${apps}`, contacts)));
    expect(await takeFromBackup(join(dir, "backup"), "HomeDomain", "Library/CallHistoryDB/%", join(dir, "calls"), dataDir, { password: given(PASSWORD) })).toMatchObject({ files: 1 });
  });
});

describe("the backup's password", () => {
  it("comes from the store, else is typed at the terminal; with neither it says how to give it, and never takes a file", async () => {
    const store = memoryStore();
    const noTerminal = () => null;
    await expect(backupPassword({ store: () => store, ask: noTerminal })()).rejects.toThrow(NoSavedBackupPassword);
    await expect(backupPassword({ store: () => store, ask: noTerminal })()).rejects.toThrow(/save it with/);
    expect(await backupPassword({ store: () => store, ask: given(PASSWORD) })()).toBe(PASSWORD);
    await Effect.runPromise(store.set(PASSWORD_NAME, PASSWORD));
    expect(await backupPassword({ store: () => store, ask: given("never asked") })()).toBe(PASSWORD);
    // Off macOS there is no Keychain: the password is typed, and with no terminal there is no way to give it.
    expect(await backupPassword({ store: () => null, ask: given(PASSWORD) })()).toBe(PASSWORD);
    await expect(backupPassword({ store: () => null, ask: noTerminal })()).rejects.toThrow(/only ever typed/);
    await expect(backupPassword({ store: () => null, ask: given("") })()).rejects.toThrow(/no password was typed/);
    // @ts-expect-error: there is no file to name; the password is never kept in one (AGENTS.md).
    backupPassword({ file: join(dir, "password") });
  });

  it("is saved only once it opens the encrypted backup, and a check says whether it does, never what it is", async () => {
    const store = memoryStore();
    const location = await backup();
    await expect(savePassword("not the made-up words", store, { location, dataDir })).rejects.toThrow(/does not open .*: nothing saved/);
    expect(await Effect.runPromise(store.get(PASSWORD_NAME))).toBeNull();
    expect(await savePassword(PASSWORD, store, { location, dataDir })).toEqual([`The iPhone backup's password is saved in the Keychain; it opens ${location}.`]);
    expect(await Effect.runPromise(store.get(PASSWORD_NAME))).toBe(PASSWORD);

    const opens = await checkBackup(location, dataDir, given(PASSWORD));
    expect(opens).toEqual({ kind: "opens", callHistory: true });
    expect(checkLines(location, await checkBackup(location, dataDir, given("not the made-up words")))).toEqual([`${location} is encrypted, and the password does not open it.`]);
    for (const line of [...checkLines(location, opens), ...(await savePassword(PASSWORD, store, { none: "no backup yet" }))]) expect(line).not.toContain(PASSWORD);

    await rm(location, { recursive: true });
    const plain = await backup({});
    expect(await checkBackup(plain, dataDir, given(PASSWORD))).toEqual({ kind: "unencrypted" });
    expect((await savePassword(PASSWORD, store, { location: plain, dataDir }))[0]).toMatch(/is not encrypted yet, so it could not be checked/);
  });

  it("is saved unchecked while the backup Finder took last is still being written, as after encryption is ticked, and a check says to let it finish", async () => {
    const store = memoryStore();
    const location = await backup();
    // Under way: its Status.plist says "new" until it finishes.
    await writeFile(join(location, "Status.plist"), statusPlist(TAKEN, "new"));
    expect(await checkBackup(location, dataDir, given(PASSWORD))).toEqual({ kind: "unfinished" });
    expect(checkLines(location, { kind: "unfinished" })).toEqual([`${location} is a backup that has not finished: let it finish, or take it again, then check again.`]);
    expect(await savePassword(PASSWORD, store, { location, dataDir })).toEqual([`The iPhone backup's password is saved in the Keychain; ${location} has not finished, so it could not be checked: let it finish, or take it again, then run check.`]);
    expect(await Effect.runPromise(store.get(PASSWORD_NAME))).toBe(PASSWORD);
  });
});
