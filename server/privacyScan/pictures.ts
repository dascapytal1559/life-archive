// What a picture holds beside its pixels, for the check of a file that is about to be public (files.ts). A PNG,
// JPEG or WebP whose parts are only its pixels and how to show them is plain: its pixels cannot be read here, so a
// person looks at it. One that carries anything else (text chunks, EXIF, XMP, a profile, credentials or a part not
// known here, which can say where and by whom it was made) carries text; one that cannot be walked to its end (its
// chunks or segments broken off, or a byte where the next is to start), or has bytes after its end, is unread: a
// viewer may still find text there.
//
// A picture embedded in text as a base64 data: address (data:image/jpeg;base64,…, any case, with any parameters before
// its base64) is decoded and judged as its own file would be: a PNG, JPEG or WebP by the same rules, a text picture
// (an SVG) by the scan given and for the pictures it embeds in turn, a few deep, and anything else by the rule its
// caller gives. Each plain one is answered decoded, so a person can look at it. Plain synchronous code (docs/effect.md).

/** What a picture holds beside its pixels: nothing ("plain"), text of its own ("text"), or what could not be read to its end, or bytes after it ("unread"). */
export type PictureText = "plain" | "text" | "unread";

/** A picture's kind, as its first bytes say, and what it holds beside its pixels. */
export interface Picture {
  readonly type: "png" | "jpeg" | "webp";
  readonly holds: PictureText;
}

/** The rules of a picture that is not plain, as the checks say them. */
export const PICTURE_RULES = {
  text: "a picture carrying more than its pixels (text, EXIF, XMP, a profile or credentials), which can say where and by whom it was made: strip it",
  unread: "a picture the scan could not read to its end, or with bytes after its end, where text may hide: write it again from its pixels alone",
} as const;

/** The rule a picture breaks, or null for a plain one. */
export const pictureRule = (picture: Picture): string | null => (picture.holds === "plain" ? null : PICTURE_RULES[picture.holds]);

const startsWith = (bytes: Buffer, ...head: number[]) => bytes.length >= head.length && head.every((byte, at) => bytes[at] === byte);
const ascii = (bytes: Buffer, from: number, to: number) => bytes.toString("latin1", from, to);

const exactly = (size: number) => (length: number) => length === size;

/** The chunks of a PNG that hold its pixels and how to show them, each with the lengths its specification allows, so none has room for anything else. */
const PNG_PICTURE: ReadonlyMap<string, (length: number) => boolean> = new Map([
  ["IHDR", exactly(13)],
  ["PLTE", (length: number) => length > 0 && length <= 768 && length % 3 === 0],
  ["IDAT", () => true],
  ["IEND", exactly(0)],
  ["tRNS", (length: number) => length <= 256],
  ["gAMA", exactly(4)],
  ["cHRM", exactly(32)],
  ["sRGB", exactly(1)],
  ["sBIT", (length: number) => length >= 1 && length <= 4],
  ["bKGD", (length: number) => length === 1 || length === 2 || length === 6],
  ["pHYs", exactly(9)],
  ["hIST", (length: number) => length <= 512 && length % 2 === 0],
  ["acTL", exactly(8)],
  ["fcTL", exactly(26)],
  ["fdAT", (length: number) => length >= 4],
]);

/** The PNG chunks a picture may hold more than one of. */
const PNG_REPEATED = new Set(["IDAT", "fcTL", "fdAT"]);

/** A PNG's: any chunk but those of its picture (PNG_PICTURE), of another length, or a second of one that comes once, is text; its chunks must run whole to its IEND, which ends the file. */
function pngText(bytes: Buffer): PictureText {
  const seen = new Set<string>();
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = ascii(bytes, at + 4, at + 8);
    const next = at + 12 + length;
    if (next > bytes.length) return "unread";
    if (!PNG_PICTURE.get(type)?.(length) || (seen.has(type) && !PNG_REPEATED.has(type))) return "text";
    seen.add(type);
    if (type === "IEND") return next === bytes.length ? "plain" : "unread";
    at = next;
  }
  return "unread";
}

/**
 * A JPEG's: any segment but those of its picture (frames, tables, scans, and a line count or restart interval of their
 * 4 bytes) and a plain JFIF APP0 (16 bytes, its thumbnail 0 by 0, as a thumbnail is a picture no one looking at the main one sees) is text:
 * a comment, every other application segment (EXIF, XMP, a colour profile and the rest) and an extension. Its segments are walked to its end (EOI), which ends the file: through each scan's coded data
 * (where 0xFF is followed by 0x00, a restart marker or more 0xFF) to the marker after it. Any number of 0xFF fill bytes
 * may stand before a marker, and a marker of no length (TEM, RSTn) has no segment.
 */
function jpegText(bytes: Buffer): PictureText {
  let at = 2;
  for (;;) {
    if (bytes[at] !== 0xff) return "unread";
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === undefined) return "unread";
    if (marker === 0xd9) return at === bytes.length ? "plain" : "unread";
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 2 > bytes.length) return "unread";
    const length = bytes.readUInt16BE(at);
    if (length < 2 || at + length > bytes.length) return "unread";
    const picture = (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) || marker === 0xda || marker === 0xdb || ((marker === 0xdc || marker === 0xdd) && length === 4);
    if (!picture && !(marker === 0xe0 && length === 16 && ascii(bytes, at + 2, at + 7) === "JFIF\0" && bytes[at + 14] === 0 && bytes[at + 15] === 0)) return "text";
    at += length;
    if (marker !== 0xda) continue;
    while (at < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== undefined && bytes[at + 1] !== 0x00 && bytes[at + 1] !== 0xff && !(bytes[at + 1]! >= 0xd0 && bytes[at + 1]! <= 0xd7))) at++;
  }
}

/** The chunks of a WebP that hold its pixels and how to show them, and nothing written beside them. */
const WEBP_PICTURE = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);

/** The chunks an animation's frame (ANMF) holds after its 16-byte header: its pixels alone. */
const WEBP_FRAME = new Set(["VP8 ", "VP8L", "ALPH"]);

/** The size of an ANMF frame's header (where, how big and how long it shows) before its own chunks. */
const ANMF_HEADER = 16;

/** The WebP chunks of one fixed length. */
const WEBP_LENGTHS: Readonly<Record<string, number>> = { VP8X: 10, ANIM: 6 };

/**
 * WebP chunks from `at` to `end`: any chunk but those `picture` names, of another length than its fixed one, a second of
 * one but a frame, or a second image (VP8 and VP8L alike, or one beside an animation's frames) is text, an animation's
 * frame walked as its own; they must run whole to `end`.
 */
function webpChunks(bytes: Buffer, at: number, end: number, picture: ReadonlySet<string>): PictureText {
  const seen = new Set<string>();
  while (at < end) {
    if (at + 8 > end) return "unread";
    const type = ascii(bytes, at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    if (!picture.has(type)) return "text";
    const next = at + 8 + length + (length & 1);
    if (next > end) return "unread";
    if (WEBP_LENGTHS[type] !== undefined && length !== WEBP_LENGTHS[type]) return "text";
    const part = type === "VP8L" ? "VP8 " : type;
    if ((type !== "ANMF" && seen.has(part)) || (part === "VP8 " && seen.has("ANMF")) || (type === "ANMF" && seen.has("VP8 "))) return "text";
    seen.add(part);
    if (type === "ANMF") {
      if (length < ANMF_HEADER) return "unread";
      const frame = webpChunks(bytes, at + 8 + ANMF_HEADER, at + 8 + length, WEBP_FRAME);
      if (frame !== "plain") return frame;
    }
    at = next;
  }
  return "plain";
}

/** A WebP's: any chunk but those of its picture (WEBP_PICTURE, and inside a frame WEBP_FRAME) is text; its chunks must run whole to the end its RIFF header gives, which ends the file. */
function webpText(bytes: Buffer): PictureText {
  if (bytes.length < 12 || 8 + bytes.readUInt32LE(4) !== bytes.length) return "unread";
  return webpChunks(bytes, 12, bytes.length, WEBP_PICTURE);
}

/** The picture `bytes` are, by their first bytes, and what it holds beside its pixels; null when they are no PNG, JPEG or WebP. */
export function pictureOf(bytes: Buffer): Picture | null {
  if (startsWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { type: "png", holds: pngText(bytes) };
  if (startsWith(bytes, 0xff, 0xd8, 0xff)) return { type: "jpeg", holds: jpegText(bytes) };
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return { type: "webp", holds: webpText(bytes) };
  return null;
}

/** The file name's ending a picture of `type` is saved with. */
export const PICTURE_EXTENSION = { png: "png", jpeg: "jpg", webp: "webp" } as const;

/**
 * A picture embedded as a base64 data: address, any case, with any parameters before its base64
 * (`data:image/svg+xml;charset=utf-8;base64,`): its bytes are the group.
 */
const EMBEDDED_PICTURE = /data:image\/[\w.+-]+(?:;[^;,\s"'()]*)*;base64,([A-Za-z0-9+/=_-]+)/gi;

/** How deep pictures embedded in pictures embedded as data: addresses are read: one deeper is a picture not read. */
const MOST_EMBEDDED_DEPTH = 4;

/** What a finding in a picture embedded in text says after its rule. */
export const EMBEDDED = ", in a picture embedded as a data: address";

/** One data: address in a text: where it starts, the rules what it holds breaks, and each plain picture it holds, decoded. */
export interface EmbeddedPicture {
  readonly index: number;
  readonly rules: readonly string[];
  readonly plain: ReadonlyArray<Picture & { readonly bytes: Buffer }>;
}

/** What the embedded pictures are judged with: the scan of a text, and the rule of bytes that are neither text nor a picture. */
export interface EmbeddedJudge {
  readonly scan: (text: string) => ReadonlyArray<{ readonly rule: string }>;
  readonly other: (bytes: Buffer) => string;
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** The rules the embedded `bytes`, `depth` data: addresses deep, break, and each plain picture in them pushed to `plain`. */
function embeddedRules(bytes: Buffer, judge: EmbeddedJudge, depth: number, plain: Array<Picture & { readonly bytes: Buffer }>): string[] {
  const picture = pictureOf(bytes);
  if (picture !== null) {
    const rule = pictureRule(picture);
    if (rule === null) plain.push({ ...picture, bytes });
    return rule === null ? [] : [rule];
  }
  let text: string;
  try {
    if (bytes.includes(0)) throw new Error("not text");
    text = UTF8.decode(bytes);
  } catch {
    return [judge.other(bytes)];
  }
  const rules = judge.scan(text).map((found) => found.rule);
  for (const match of text.matchAll(EMBEDDED_PICTURE)) {
    rules.push(...(depth >= MOST_EMBEDDED_DEPTH ? [PICTURE_RULES.unread] : embeddedRules(Buffer.from(match[1]!, "base64"), judge, depth + 1, plain)));
  }
  return rules;
}

/** Each picture `text` embeds as a base64 data: address, judged as its own file would be (see the top), at the address. */
export function embeddedPictures(text: string, judge: EmbeddedJudge): EmbeddedPicture[] {
  return [...text.matchAll(EMBEDDED_PICTURE)].map((match) => {
    const plain: Array<Picture & { readonly bytes: Buffer }> = [];
    const rules = embeddedRules(Buffer.from(match[1]!, "base64"), judge, 1, plain);
    return { index: match.index, rules, plain };
  });
}
