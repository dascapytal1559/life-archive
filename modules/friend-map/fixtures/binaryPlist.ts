// Writes a binary property list ("bplist00"), for the made-up iPhone backups the tests read (connectors/binaryPlist.ts
// reads them): what a backup's Manifest.plist, Status.plist and file records hold. Four-byte offsets and references,
// each value its own object.

import { type PlistValue, PlistUid } from "../connectors/binaryPlist.ts";

const APPLE_EPOCH_S = 978_307_200;

export function writeBinaryPlist(top: PlistValue): Buffer {
  const objects: Buffer[] = [];
  const add = (value: PlistValue): number => {
    const ref = objects.length;
    objects.push(Buffer.alloc(0));
    objects[ref] = encode(value);
    return ref;
  };
  const length = (high: number, count: number): Buffer => {
    if (count < 15) return Buffer.from([(high << 4) | count]);
    const int = Buffer.alloc(5);
    int[0] = 0x12;
    int.writeUInt32BE(count, 1);
    return Buffer.concat([Buffer.from([(high << 4) | 0x0f]), int]);
  };
  const refs = (list: number[]): Buffer => {
    const out = Buffer.alloc(list.length * 4);
    list.forEach((ref, i) => out.writeUInt32BE(ref, i * 4));
    return out;
  };
  const encode = (value: PlistValue): Buffer => {
    if (value === null) return Buffer.from([0x00]);
    if (value === false) return Buffer.from([0x08]);
    if (value === true) return Buffer.from([0x09]);
    if (typeof value === "number" && Number.isInteger(value) || typeof value === "bigint") {
      const out = Buffer.alloc(9);
      out[0] = 0x13;
      out.writeBigInt64BE(BigInt(value), 1);
      return out;
    }
    if (typeof value === "number") {
      const out = Buffer.alloc(9);
      out[0] = 0x23;
      out.writeDoubleBE(value, 1);
      return out;
    }
    if (value instanceof Date) {
      const out = Buffer.alloc(9);
      out[0] = 0x33;
      out.writeDoubleBE(value.getTime() / 1000 - APPLE_EPOCH_S, 1);
      return out;
    }
    if (Buffer.isBuffer(value)) return Buffer.concat([length(0x4, value.length), value]);
    if (typeof value === "string") {
      // eslint-disable-next-line no-control-regex
      if (/^[\x00-\x7f]*$/.test(value)) return Buffer.concat([length(0x5, value.length), Buffer.from(value, "latin1")]);
      const utf16 = Buffer.from(value, "utf16le").swap16();
      return Buffer.concat([length(0x6, utf16.length / 2), utf16]);
    }
    if (value instanceof PlistUid) {
      const out = Buffer.alloc(5);
      out[0] = 0x83;
      out.writeUInt32BE(value.uid, 1);
      return out;
    }
    if (Array.isArray(value)) return Buffer.concat([length(0xa, value.length), refs(value.map(add))]);
    const keys = Object.keys(value);
    const keyRefs = keys.map((key) => add(key));
    const valueRefs = keys.map((key) => add(value[key]));
    return Buffer.concat([length(0xd, keys.length), refs([...keyRefs, ...valueRefs])]);
  };
  const top_ = add(top);
  const header = Buffer.from("bplist00", "latin1");
  const offsets: number[] = [];
  let at = header.length;
  for (const object of objects) {
    offsets.push(at);
    at += object.length;
  }
  const table = refs(offsets);
  const trailer = Buffer.alloc(32);
  trailer[6] = 4;
  trailer[7] = 4;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(BigInt(top_), 16);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([header, ...objects, table, trailer]);
}
