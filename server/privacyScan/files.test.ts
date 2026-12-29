// The privacy check of one file (files.ts), with a made-up dictionary: a database, an archive, a picture carrying text and
// a file the scan cannot read are each a finding of their own; a plain picture is answered for a person to look at; a link
// inside the tree passes, the path it holds scanned; a file's path is scanned too, its finding naming the path with what
// was found as "…"; a file of one installation's own is a finding by its name; a JPEG's EXIF is found behind the fill
// bytes a marker may have, and after a scan's coded data; a picture the scan cannot read to its end, or with bytes after
// it, is a finding; and a plain picture embedded as a data: address is named at it and given decoded.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { zipBytes } from "../connectors/zip.ts";
import { FILE_RULES, masked, scanFile, type ScannedFile } from "./files.ts";
import { pictureOf } from "./pictures.ts";
import { emptyDictionary, PrivacyScanner, RULES } from "./scan.ts";

const PLANTED_NAME = "Ada Sample";
/** A JFIF APP0 as the JFIF 1.02 specification lays it out: its identifier, version, units, two densities, and a 0 by 0 thumbnail. */
const PLAIN_JFIF = "JFIF\0\x01\x02\0\0\x01\0\x01\0\0";
const PLANTED_TERM = "qz7";

/** The scanner over a made-up dictionary that holds the planted name and the planted term. */
const scanner = new PrivacyScanner({ ...emptyDictionary(), person_names: [PLANTED_NAME, "Bruno Placeholder"] }, { terms: [PLANTED_TERM] });

/** Each of `files` (path to contents) and `links` (path to the path held) scanned, in the paths' order: every finding, and every plain picture. */
function scanAll(files: Record<string, string | Uint8Array>, links: Record<string, string> = {}) {
  const entries: ScannedFile[] = [
    ...Object.entries(files).map(([file, contents]) => ({ file, bytes: Buffer.from(contents as Uint8Array) })),
    ...Object.entries(links).map(([file, link]) => ({ file, link })),
  ].sort((a, b) => (a.file < b.file ? -1 : 1));
  const scans = entries.map((entry) => scanFile(entry, scanner));
  const pictures = scans.flatMap((scan) => scan.pictures);
  return { findings: scans.flatMap((scan) => scan.findings), pictures, names: pictures.map((picture) => picture.name) };
}

/** A PNG of one chunk besides its header and end: enough for the scan, which reads no pixels. */
function png(extra?: { type: string; data: string }): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    ...(extra ? [chunk(extra.type, Buffer.from(extra.data, "latin1"))] : []),
    chunk("IDAT", Buffer.from([1, 2, 3])),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("scanFile", () => {
  it("finds a database, by its header or by its name", () => {
    const folder = mkdtempSync(join(tmpdir(), "privacy-scan-"));
    try {
      const db = new DatabaseSync(join(folder, "beds"));
      db.exec("CREATE TABLE bed (name TEXT)");
      db.close();
      expect(scanAll({ "fixtures/beds.bin": readFileSync(join(folder, "beds")), "fixtures/empty.db": "" }).findings).toEqual([
        { file: "fixtures/beds.bin", line: 0, column: 0, rule: FILE_RULES.database },
        { file: "fixtures/empty.db", line: 0, column: 0, rule: FILE_RULES.database },
      ]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("names a plain picture as not read, and finds one carrying text, an archive and a file it cannot read", () => {
    const scan = scanAll({
      "docs/plain.png": png(),
      "docs/tagged.png": png({ type: "tEXt", data: "Author\0someone" }),
      "fixtures/export.zip": zipBytes([{ name: "beds.json", data: "[]" }]),
      "fixtures/blob.bin": Buffer.from([0x00, 0x01, 0xfe, 0xff, 0x10]),
    });
    expect(scan.names).toEqual(["docs/plain.png"]);
    expect(scan.findings).toEqual([
      { file: "docs/tagged.png", line: 0, column: 0, rule: FILE_RULES.pictureText },
      { file: "fixtures/blob.bin", line: 0, column: 0, rule: FILE_RULES.unreadable },
      { file: "fixtures/export.zip", line: 0, column: 0, rule: FILE_RULES.archive },
    ]);
  });

  it("scans the path a link holds, lets one inside the tree through, and finds one that leads out", () => {
    const links = { "CLAUDE.md": "README.md", "server/up.ts": "../package.json", "server/out.ts": "../../elsewhere.ts", "docs.md": "/var/docs.md", "named.md": `${PLANTED_TERM}/notes.md` };
    const scan = scanAll({}, links);
    expect(scan.findings).toEqual([
      { file: "docs.md", line: 0, column: 0, rule: FILE_RULES.link },
      { file: "named.md", line: 1, column: 1, rule: RULES.term },
      { file: "server/out.ts", line: 0, column: 0, rule: FILE_RULES.link },
    ]);
  });

  it("scans each file's path, naming it with what was found as \"…\", whatever the file holds", () => {
    const scan = scanAll({ [`docs/notes/${PLANTED_NAME}.md`]: "# Notes\n", [`config/${PLANTED_TERM}/hosts.txt`]: "none\n" });
    expect(scan.findings).toEqual([
      { file: "config/…/hosts.txt", line: 0, column: 0, rule: `${RULES.term}, in its path` },
      { file: "docs/notes/….md", line: 0, column: 0, rule: `${RULES.person}, in its path` },
    ]);
    expect(JSON.stringify(scan)).not.toContain(PLANTED_NAME);
    expect(JSON.stringify(scan)).not.toContain(PLANTED_TERM);
  });

  it("finds a file of one installation's own by its name, at any depth, and passes .env.example", () => {
    const scan = scanAll({ ".env.example": "LIFE_ARCHIVE_DATA=\n", ".env.local": "PORT=1\n", "modules/garden/.env": "PORT=2\n", "AGENTS.local.md": "# Orders\n", "modules/garden/CLAUDE.local.md": "# Orders\n" });
    expect(scan.findings).toEqual([
      { file: ".env.local", line: 0, column: 0, rule: FILE_RULES.local },
      { file: "AGENTS.local.md", line: 0, column: 0, rule: FILE_RULES.local },
      { file: "modules/garden/.env", line: 0, column: 0, rule: FILE_RULES.local },
      { file: "modules/garden/CLAUDE.local.md", line: 0, column: 0, rule: FILE_RULES.local },
    ]);
  });

  it("finds a JPEG's EXIF behind fill bytes before its marker, and names a plain one as not read", () => {
    const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), data]);
    const start = Buffer.from([0xff, 0xd8]);
    const picture = Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]);
    const exif = segment(0xe1, Buffer.from("Exif\0\0made-up camera", "latin1"));
    const scan = scanAll({
      "docs/plain.jpg": Buffer.concat([start, segment(0xe0, Buffer.from(PLAIN_JFIF, "latin1")), Buffer.from([0xff, 0xff]), picture]),
      "docs/filled.jpg": Buffer.concat([start, Buffer.from([0xff, 0xff, 0xff]), exif, picture]),
    });
    expect(scan.findings).toEqual([{ file: "docs/filled.jpg", line: 0, column: 0, rule: FILE_RULES.pictureText }]);
    expect(scan.names).toEqual(["docs/plain.jpg"]);
  });

  it("judges a picture embedded as a data: address as it would the picture's own file, at the address", () => {
    const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), data]);
    const jpeg = (...segments: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]).toString("base64");
    const tagged = jpeg(segment(0xe1, Buffer.from("Exif\0\0GPS made-up place", "latin1")));
    const plain = jpeg(segment(0xe0, Buffer.from(PLAIN_JFIF, "latin1")));
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><title>${PLANTED_NAME}</title></svg>`).toString("base64");
    const scan = scanAll({
      "docs/tagged.svg": `<svg xmlns="http://www.w3.org/2000/svg">\n<image href="data:image/jpeg;base64,${tagged}"/></svg>\n`,
      "docs/plain.css": `.a { background: url(data:image/jpeg;base64,${plain}); }\n`,
      "docs/named.md": `An icon: ![icon](data:image/svg+xml;base64,${svg})\n`,
    });
    expect(scan.findings).toEqual([
      { file: "docs/named.md", line: 1, column: 18, rule: `${RULES.person}, in a picture embedded as a data: address` },
      { file: "docs/tagged.svg", line: 2, column: 14, rule: `${FILE_RULES.pictureText}, in a picture embedded as a data: address` },
    ]);
    // The plain one is named as not read at its address, and given decoded for a person to look at.
    expect(scan.names).toEqual(["docs/plain.css@1:22"]);
    expect(scan.pictures.map((picture) => ({ name: picture.name, type: picture.type, bytes: picture.bytes.toString("base64") }))).toEqual([{ name: "docs/plain.css@1:22", type: "jpeg", bytes: plain }]);
    expect(JSON.stringify(scan)).not.toContain(PLANTED_NAME);
  });

  it("names each plain picture an embedded SVG holds at the SVG's address, and one in a file whose path holds a name with it masked", () => {
    const one = png().toString("base64");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,${one}"/><image href="data:image/png;base64,${one}"/></svg>`).toString("base64");
    const scan = scanAll({ "docs/icons.md": `Icons:\n![two](data:image/svg+xml;base64,${svg})\n`, [`docs/${PLANTED_NAME}.html`]: `<img src="data:image/png;base64,${one}">\n` });
    expect(scan.names).toEqual(["docs/….html@1:11", "docs/icons.md@2:8#1", "docs/icons.md@2:8#2"]);
    expect(scan.pictures.map((picture) => picture.name)).toEqual(scan.names);
    expect(scan.pictures.every((picture) => picture.type === "png" && picture.bytes.equals(png()))).toBe(true);
  });

  it("finds a picture embedded with parameters before its base64, in any case, and one embedded in an embedded picture", () => {
    const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), data]);
    const tagged = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, Buffer.from("Exif\0\0GPS made-up place", "latin1")), Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]).toString("base64");
    const named = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><title>${PLANTED_NAME}</title></svg>`).toString("base64");
    const nesting = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/jpeg;base64,${tagged}"/></svg>`).toString("base64");
    const deep = (layers: number): string => {
      let inner = tagged;
      let type = "jpeg";
      for (let n = 0; n < layers; n++) {
        inner = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/${type};base64,${inner}"/></svg>`).toString("base64");
        type = "svg+xml";
      }
      return inner;
    };
    const scan = scanAll({
      "docs/a-parameters.md": `![photo](data:image/jpeg;name=made-up.jpg;base64,${tagged})\n`,
      "docs/b-charset.html": `<img src="data:image/svg+xml;charset=utf-8;base64,${named}">\n`,
      "docs/c-upper.css": `.a { background: url(DATA:IMAGE/JPEG;BASE64,${tagged}); }\n`,
      "docs/d-nested.md": `![icon](data:image/svg+xml;base64,${nesting})\n`,
      "docs/e-too-deep.md": `![icon](data:image/svg+xml;base64,${deep(5)})\n`,
    });
    expect(scan.findings).toEqual([
      { file: "docs/a-parameters.md", line: 1, column: 10, rule: `${FILE_RULES.pictureText}, in a picture embedded as a data: address` },
      { file: "docs/b-charset.html", line: 1, column: 11, rule: `${RULES.person}, in a picture embedded as a data: address` },
      { file: "docs/c-upper.css", line: 1, column: 22, rule: `${FILE_RULES.pictureText}, in a picture embedded as a data: address` },
      { file: "docs/d-nested.md", line: 1, column: 9, rule: `${FILE_RULES.pictureText}, in a picture embedded as a data: address` },
      { file: "docs/e-too-deep.md", line: 1, column: 9, rule: `${FILE_RULES.pictureUnread}, in a picture embedded as a data: address` },
    ]);
    expect(JSON.stringify(scan)).not.toContain(PLANTED_NAME);
  });

  it("masks a name in text a check prints, such as a link's path and where it leads", () => {
    expect(masked("assets/Ada Sample.png", scanner)).toBe("assets/….png");
    expect(masked("server/beds.ts", scanner)).toBe("server/beds.ts");
  });

  it("finds a picture it cannot read to its end, or with bytes after its end, and still reads a JPEG past its coded data", () => {
    const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), data]);
    const start = Buffer.from([0xff, 0xd8]);
    const jfif = segment(0xe0, Buffer.from(PLAIN_JFIF, "latin1"));
    const exif = segment(0xe1, Buffer.from("Exif\0\0GPS made-up place", "latin1"));
    const scanned = Buffer.from([0xff, 0xda, 0, 2, 1, 0xff, 0x00, 2, 0xff, 0xd0, 3]);
    const end = Buffer.from([0xff, 0xd9]);
    const riff = (chunks: Buffer, after = Buffer.alloc(0)) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(4 + chunks.length);
      return Buffer.concat([Buffer.from("RIFF", "latin1"), size, Buffer.from("WEBP", "latin1"), chunks, after]);
    };
    const vp8 = Buffer.concat([Buffer.from("VP8 ", "latin1"), Buffer.from([4, 0, 0, 0]), Buffer.from([1, 2, 3, 4])]);
    const scan = scanAll({
      "docs/plain.jpg": Buffer.concat([start, jfif, scanned, end]),
      "docs/plain.png": png(),
      "docs/plain.webp": riff(vp8),
      "docs/strayed.jpg": Buffer.concat([start, jfif, Buffer.from([0, 0]), exif, scanned, end]),
      "docs/later.jpg": Buffer.concat([start, jfif, scanned, exif, scanned, end]),
      "docs/tail.jpg": Buffer.concat([start, jfif, scanned, end, exif]),
      "docs/tail.png": Buffer.concat([png(), Buffer.from("made-up words", "latin1")]),
      "docs/endless.png": png().subarray(0, -12),
      "docs/tail.webp": riff(vp8, Buffer.from("made-up words", "latin1")),
    });
    expect(scan.findings).toEqual([
      { file: "docs/endless.png", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
      { file: "docs/later.jpg", line: 0, column: 0, rule: FILE_RULES.pictureText },
      { file: "docs/strayed.jpg", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
      { file: "docs/tail.jpg", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
      { file: "docs/tail.png", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
      { file: "docs/tail.webp", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
    ]);
    expect(scan.names).toEqual(["docs/plain.jpg", "docs/plain.png", "docs/plain.webp"]);
  });

  it("takes a picture as plain only when every part of it is one of its pixels or how to show them", () => {
    const segment = (marker: number, data: string) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), Buffer.from(data, "latin1")]);
    const jpeg = (...segments: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])]);
    const riff = (...chunks: Array<[string, string]>) => {
      const body = Buffer.concat(chunks.map(([type, data]) => {
        const size = Buffer.alloc(4);
        size.writeUInt32LE(data.length);
        return Buffer.concat([Buffer.from(type, "latin1"), size, Buffer.from(data, "latin1"), Buffer.alloc(data.length & 1)]);
      }));
      const size = Buffer.alloc(4);
      size.writeUInt32LE(4 + body.length);
      return Buffer.concat([Buffer.from("RIFF", "latin1"), size, Buffer.from("WEBP", "latin1"), body]);
    };
    const scan = scanAll({
      "docs/shown.png": png({ type: "pHYs", data: "\0\0\x0b\x13\0\0\x0b\x13\x01" }),
      "docs/credentials.png": png({ type: "caBX", data: "made-up manifest" }),
      "docs/profile.png": png({ type: "iCCP", data: "Made-up profile\0\0x" }),
      "docs/shown.webp": riff(["VP8 ", "pix!"]),
      "docs/profile.webp": riff(["VP8 ", "pix!"], ["ICCP", "made-up profile"]),
      "docs/credentials.webp": riff(["VP8 ", "pix!"], ["C2PA", "made-up manifest"]),
      "docs/shown.jpg": jpeg(segment(0xe0, PLAIN_JFIF), segment(0xdb, "tables")),
      "docs/other-app0.jpg": jpeg(segment(0xe0, "JFXX\0made-up thumbnail")),
      "docs/profile.jpg": jpeg(segment(0xe0, PLAIN_JFIF), segment(0xe2, "ICC_PROFILE\0made-up")),
    });
    expect(scan.findings).toEqual(["docs/credentials.png", "docs/credentials.webp", "docs/other-app0.jpg", "docs/profile.jpg", "docs/profile.png", "docs/profile.webp"].map((file) => ({ file, line: 0, column: 0, rule: FILE_RULES.pictureText })));
    expect(scan.names).toEqual(["docs/shown.jpg", "docs/shown.png", "docs/shown.webp"]);
  });

  it("reads a JFIF header as plain only at its 16 bytes with no thumbnail: a thumbnail is a picture no one looking at the main one sees", () => {
    const segment = (marker: number, data: string) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), Buffer.from(data, "latin1")]);
    const jpeg = (app0: Buffer) => Buffer.concat([Buffer.from([0xff, 0xd8]), app0, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
    const header = PLAIN_JFIF.slice(0, -2);
    expect(pictureOf(jpeg(segment(0xe0, PLAIN_JFIF)))?.holds).toBe("plain");
    // A 1 by 1 thumbnail of three bytes, as JFIF 1.02 lays one out; dimensions said with none there; bytes after a 0 by 0 header.
    expect(pictureOf(jpeg(segment(0xe0, `${header}\x01\x01abc`)))?.holds).toBe("text");
    expect(pictureOf(jpeg(segment(0xe0, `${header}\x01\0`)))?.holds).toBe("text");
    expect(pictureOf(jpeg(segment(0xe0, `${header}\0\x01`)))?.holds).toBe("text");
    expect(pictureOf(jpeg(segment(0xe0, `${PLAIN_JFIF}made-up words`)))?.holds).toBe("text");
  });

  it("takes no fixed-size part of another length as plain, and no second image in a WebP", () => {
    const words = "made-up words kept in a part of a picture";
    const segment = (marker: number, data: string) => Buffer.concat([Buffer.from([0xff, marker, 0, data.length + 2]), Buffer.from(data, "latin1")]);
    const jpeg = (...segments: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])]);
    const chunk = (type: string, data: string) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(data.length);
      return Buffer.concat([Buffer.from(type, "latin1"), size, Buffer.from(data, "latin1"), Buffer.alloc(data.length & 1)]);
    };
    const riff = (...chunks: Buffer[]) => {
      const body = Buffer.concat(chunks);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(4 + body.length);
      return Buffer.concat([Buffer.from("RIFF", "latin1"), size, Buffer.from("WEBP", "latin1"), body]);
    };
    const holds = (bytes: Buffer) => pictureOf(bytes)?.holds;
    // Each length from the PNG, JPEG and WebP specifications.
    for (const [type, size] of [["gAMA", 4], ["cHRM", 32], ["sRGB", 1], ["pHYs", 9], ["acTL", 8], ["fcTL", 26]] as const) {
      expect(holds(png({ type, data: "x".repeat(size) })), type).toBe("plain");
      expect(holds(png({ type, data: words })), type).toBe("text");
    }
    expect(holds(jpeg(segment(0xdd, "\0\x08")))).toBe("plain");
    for (const marker of [0xdd, 0xdc, 0xde, 0xdf]) expect(holds(jpeg(segment(marker, words))), marker.toString(16)).toBe("text");
    const image = chunk("VP8 ", "pix!");
    expect(holds(riff(chunk("VP8X", "\0".repeat(10)), image))).toBe("plain");
    expect(holds(riff(chunk("VP8X", words), image))).toBe("text");
    expect(holds(riff(chunk("ANIM", words), image))).toBe("text");
    expect(holds(riff(image, chunk("VP8 ", "more")))).toBe("text");
    expect(holds(riff(image, chunk("VP8L", "more")))).toBe("text");
    expect(holds(riff(image, chunk("ANMF", "\0".repeat(16))))).toBe("text");
  });

  it("walks an animated WebP's frames: a frame holding more than its pixels is a finding, one broken off is not read", () => {
    const chunk = (type: string, data: string) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(data.length);
      return Buffer.concat([Buffer.from(type, "latin1"), size, Buffer.from(data, "latin1"), Buffer.alloc(data.length & 1)]).toString("latin1");
    };
    const riff = (...chunks: string[]) => {
      const body = Buffer.from(chunks.join(""), "latin1");
      const size = Buffer.alloc(4);
      size.writeUInt32LE(4 + body.length);
      return Buffer.concat([Buffer.from("RIFF", "latin1"), size, Buffer.from("WEBP", "latin1"), body]);
    };
    const header = "\0".repeat(16);
    const animated = (...frame: string[]) => riff(chunk("VP8X", "\x02\0\0\0\0\0\0\0\0\0"), chunk("ANIM", "\0\0\0\0\0\0"), chunk("ANMF", header + frame.join("")));
    const scan = scanAll({
      "docs/moving.webp": animated(chunk("ALPH", "a!"), chunk("VP8 ", "pix!")),
      "docs/noted.webp": animated(chunk("VP8 ", "pix!"), chunk("XMP ", "made-up words")),
      "docs/nested.webp": animated(chunk("ANMF", header + chunk("VP8 ", "pix!"))),
      "docs/short.webp": riff(chunk("ANMF", "\0\0\0\0")),
    });
    expect(scan.findings).toEqual([
      { file: "docs/nested.webp", line: 0, column: 0, rule: FILE_RULES.pictureText },
      { file: "docs/noted.webp", line: 0, column: 0, rule: FILE_RULES.pictureText },
      { file: "docs/short.webp", line: 0, column: 0, rule: FILE_RULES.pictureUnread },
    ]);
    expect(scan.names).toEqual(["docs/moving.webp"]);
  });
});
