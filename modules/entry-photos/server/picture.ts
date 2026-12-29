// What the archive reads of a photo's file without looking at its picture: what kind of picture it is, from the first
// bytes its format begins with (never its name), and when it says it was taken, from its EXIF (the capture time a
// camera or a phone writes: DateTimeOriginal, else DateTimeDigitized, with OffsetTimeOriginal's offset when it gives
// one). Neither reads a pixel: the EXIF is a table of tags beside the picture, found where each format keeps it (a JPEG's
// APP1, a PNG's eXIf, a WebP's EXIF chunk, a HEIC's or an AVIF's Exif item, a TIFF's own header), every offset checked
// against the file's length, and anything it cannot read is no time at all rather than a guess.

/** The kinds of picture a photo may be: each its media type, the extension its file is kept with, and how its bytes begin. */
const KINDS: ReadonlyArray<{ type: string; extension: string; is: (head: Buffer) => boolean }> = [
  { type: "image/jpeg", extension: "jpg", is: (h) => h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff },
  { type: "image/png", extension: "png", is: (h) => h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "image/gif", extension: "gif", is: (h) => h.subarray(0, 4).toString("latin1") === "GIF8" },
  { type: "image/webp", extension: "webp", is: (h) => h.subarray(0, 4).toString("latin1") === "RIFF" && h.subarray(8, 12).toString("latin1") === "WEBP" },
  { type: "image/heic", extension: "heic", is: (h) => brandOf(h) !== null && ["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"].includes(brandOf(h)!) },
  { type: "image/avif", extension: "avif", is: (h) => brandOf(h) !== null && ["avif", "avis"].includes(brandOf(h)!) },
  { type: "image/heif", extension: "heif", is: (h) => brandOf(h) !== null && ["mif1", "msf1"].includes(brandOf(h)!) },
  { type: "image/tiff", extension: "tiff", is: (h) => tiffOrder(h, 0) !== null },
];

/** An ISO base media file's major brand (`ftyp` at its start): heic, avif, mif1...; null for any other file. */
function brandOf(head: Buffer): string | null {
  return head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp" ? head.subarray(8, 12).toString("latin1") : null;
}

/** The picture kinds a photo may be, by media type, as an agent is told them. */
export const PICTURE_TYPES = KINDS.map((kind) => kind.type);

/** What kind of picture `bytes` is, by how they begin; null for anything that is no picture of these kinds. */
export function pictureKind(bytes: Buffer): { type: string; extension: string } | null {
  const kind = KINDS.find((k) => k.is(bytes.subarray(0, 32)));
  return kind ? { type: kind.type, extension: kind.extension } : null;
}

/** The byte order of a TIFF header at `at` ("II*\0" or "MM\0*"), or null when there is none. */
function tiffOrder(bytes: Buffer, at: number): "le" | "be" | null {
  if (at < 0 || at + 8 > bytes.length) return null;
  if (bytes[at] === 0x49 && bytes[at + 1] === 0x49 && bytes[at + 2] === 0x2a && bytes[at + 3] === 0x00) return "le";
  if (bytes[at] === 0x4d && bytes[at + 1] === 0x4d && bytes[at + 2] === 0x00 && bytes[at + 3] === 0x2a) return "be";
  return null;
}

const DATE_TIME_ORIGINAL = 0x9003;
const DATE_TIME_DIGITIZED = 0x9004;
const OFFSET_TIME_ORIGINAL = 0x9011;
const OFFSET_TIME_DIGITIZED = 0x9012;
const EXIF_IFD = 0x8769;
const ASCII = 2;
const LONG = 4;

/** The most entries an IFD is read for: a real one holds tens; more is no IFD. */
const MOST_ENTRIES = 512;

/** A TIFF block of `bytes` from `base` in `order`: its tags read by number, every offset kept inside the file. */
function tiffReader(bytes: Buffer, base: number, order: "le" | "be") {
  const u16 = (at: number) => (at + 2 <= bytes.length ? (order === "le" ? bytes.readUInt16LE(at) : bytes.readUInt16BE(at)) : null);
  const u32 = (at: number) => (at + 4 <= bytes.length ? (order === "le" ? bytes.readUInt32LE(at) : bytes.readUInt32BE(at)) : null);
  /** The IFD at `offset` (from the block's start), each tag's type, count and where its value is. */
  const ifd = (offset: number): Map<number, { type: number; count: number; value: number }> | null => {
    const at = base + offset;
    const count = u16(at);
    if (count === null || count === 0 || count > MOST_ENTRIES || at + 2 + count * 12 > bytes.length) return null;
    const tags = new Map<number, { type: number; count: number; value: number }>();
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      tags.set(u16(entry)!, { type: u16(entry + 2)!, count: u32(entry + 4)!, value: entry + 8 });
    }
    return tags;
  };
  /** An ASCII tag's text, without its closing NUL; null for a tag of another type or out of the file. */
  const text = (tag: { type: number; count: number; value: number } | undefined): string | null => {
    if (!tag || tag.type !== ASCII || tag.count === 0 || tag.count > 64) return null;
    const at = tag.count <= 4 ? tag.value : base + (u32(tag.value) ?? Number.MAX_SAFE_INTEGER);
    if (at + tag.count > bytes.length) return null;
    return bytes.subarray(at, at + tag.count).toString("latin1").replace(/\0+$/, "");
  };
  const first = u32(base + 4);
  return { ifd, text, first, u32 };
}

/** "2026:11:20 08:12:33" and "+11:00" as an instant's words: 2026-11-20T08:12:33+11:00, with no offset when none is given. */
function instantWords(stamp: string, offset: string | null): string | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(stamp.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  if (y === "0000" || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31 || Number(h) > 23 || Number(mi) > 59 || Number(s) > 60) return null;
  const zone = offset !== null && /^[+-]\d{2}:\d{2}$/.test(offset.trim()) ? offset.trim() : "";
  return `${y}-${mo}-${d}T${h}:${mi}:${s}${zone}`;
}

/** When the TIFF block at `base` says its picture was taken, or null when it says nothing it can be read for. */
function takenFrom(bytes: Buffer, base: number): string | null {
  const order = tiffOrder(bytes, base);
  if (order === null) return null;
  const tiff = tiffReader(bytes, base, order);
  if (tiff.first === null) return null;
  const ifd0 = tiff.ifd(tiff.first);
  const pointer = ifd0?.get(EXIF_IFD);
  if (!pointer || pointer.type !== LONG) return null;
  const exif = tiff.ifd(tiff.u32(pointer.value) ?? Number.MAX_SAFE_INTEGER);
  if (!exif) return null;
  const original = tiff.text(exif.get(DATE_TIME_ORIGINAL));
  if (original !== null) return instantWords(original, tiff.text(exif.get(OFFSET_TIME_ORIGINAL)));
  const digitized = tiff.text(exif.get(DATE_TIME_DIGITIZED));
  return digitized === null ? null : instantWords(digitized, tiff.text(exif.get(OFFSET_TIME_DIGITIZED)));
}

/** The most places a TIFF header is looked for in a file whose format keeps its EXIF somewhere inside (a HEIC's item). */
const MOST_TRIES = 64;

/** Every place in `bytes` that `marker` starts, from `from`, at most `most`. */
function placesOf(bytes: Buffer, marker: Buffer, most: number, from = 0): number[] {
  const places: number[] = [];
  for (let at = bytes.indexOf(marker, from); at !== -1 && places.length < most; at = bytes.indexOf(marker, at + 1)) places.push(at);
  return places;
}

/** A PNG's eXIf chunk's data (a TIFF block), or null when it has none. */
function pngExif(bytes: Buffer): number | null {
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString("latin1");
    if (type === "eXIf") return at + 8;
    if (type === "IDAT" || type === "IEND") return null;
    at += 12 + length;
  }
  return null;
}

/**
 * When `bytes` (a photo's file) says it was taken: its EXIF's DateTimeOriginal (else DateTimeDigitized), with its offset
 * when the file gives one ("2026-11-20T08:12:33+11:00"), else as the camera's clock read it ("2026-11-20T08:12:33");
 * null when it says nothing that can be read.
 */
export function takenAt(bytes: Buffer): string | null {
  const kind = pictureKind(bytes);
  if (kind === null) return null;
  if (kind.type === "image/tiff") return takenFrom(bytes, 0);
  if (kind.type === "image/png") {
    const at = pngExif(bytes);
    return at === null ? null : (tiffOrder(bytes, at) !== null ? takenFrom(bytes, at) : takenFrom(bytes, at + 6));
  }
  // A JPEG's APP1, a WebP's EXIF chunk and most HEIC and AVIF items begin "Exif\0\0" before the TIFF block; some HEIC
  // and AVIF items hold the TIFF block alone. The first that reads as one is the file's.
  for (const at of placesOf(bytes, Buffer.from("Exif\0\0", "latin1"), MOST_TRIES)) {
    const taken = takenFrom(bytes, at + 6);
    if (taken !== null) return taken;
  }
  if (kind.type === "image/jpeg" || kind.type === "image/webp" || kind.type === "image/gif") return null;
  for (const at of [...placesOf(bytes, Buffer.from("II*\0", "latin1"), MOST_TRIES), ...placesOf(bytes, Buffer.from("MM\0*", "latin1"), MOST_TRIES)].sort((a, b) => a - b)) {
    const taken = takenFrom(bytes, at);
    if (taken !== null) return taken;
  }
  return null;
}
