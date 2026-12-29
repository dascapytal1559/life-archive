// Reads a binary property list ("bplist00"), as an iPhone backup writes its Manifest.plist and each file's record in
// Manifest.db (an NSKeyedArchiver archive), on any system: macOS's plutil is not needed, so an encrypted backup reads on
// Linux too. It reads what those files hold: null, booleans, integers, reals, dates, data, strings (ASCII and UTF-16),
// UIDs (an archive's references, as PlistUid), arrays, sets and dictionaries. Anything else is refused.
//
// The format (Apple's CFBinaryPList.c): the header "bplist00"; the objects, each a marker byte (its type in the high
// four bits, a count or size in the low four, 0xF meaning an integer object follows with the count); the offset
// table; and a 32-byte trailer giving the offsets' and references' sizes, how many objects, the top object and where
// the offset table is.

/** A UID: an NSKeyedArchiver archive's reference to another of its $objects (its index there). */
export class PlistUid {
  readonly uid: number;
  constructor(uid: number) {
    this.uid = uid;
  }
}

export type PlistValue = null | boolean | number | bigint | Date | Buffer | string | PlistUid | PlistValue[] | { [key: string]: PlistValue };

/** Seconds from 1970 to 2001-01-01, where a property list's dates count from. */
const APPLE_EPOCH_S = 978_307_200;

export function isBinaryPlist(data: Buffer): boolean {
  return data.length >= 40 && data.subarray(0, 8).toString("latin1") === "bplist00";
}

/** The top object of the binary property list `data`; throws, saying why, on anything that is not one. */
export function readBinaryPlist(data: Buffer): PlistValue {
  if (!isBinaryPlist(data)) throw new Error("it is not a binary property list");
  const trailer = data.subarray(data.length - 32);
  const offsetSize = trailer[6];
  const refSize = trailer[7];
  const count = Number(trailer.readBigUInt64BE(8));
  const top = Number(trailer.readBigUInt64BE(16));
  const tableAt = Number(trailer.readBigUInt64BE(24));
  if (![1, 2, 4, 8].includes(offsetSize) || ![1, 2, 4, 8].includes(refSize) || top >= count || tableAt + count * offsetSize > data.length - 32) {
    throw new Error("its trailer does not describe a binary property list");
  }
  const uint = (at: number, size: number): number => {
    if (at + size > data.length) throw new Error("it ends in the middle of an object");
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + data[at + i];
    return value;
  };
  const offsetOf = (ref: number): number => {
    if (ref >= count) throw new Error("it refers to an object it does not hold");
    return uint(tableAt + ref * offsetSize, offsetSize);
  };
  // Each object is read once and kept, so an archive's shared references are one value.
  const read = new Map<number, PlistValue>();
  const reading = new Set<number>();

  const object = (ref: number): PlistValue => {
    const kept = read.get(ref);
    if (kept !== undefined) return kept;
    if (reading.has(ref)) throw new Error("it holds an object that contains itself");
    reading.add(ref);
    const value = parse(offsetOf(ref));
    reading.delete(ref);
    read.set(ref, value);
    return value;
  };

  /** The count in a marker's low four bits, or the integer object after it when they are 0xF: [count, where the body starts]. */
  const lengthAt = (at: number): [number, number] => {
    const low = data[at] & 0x0f;
    if (low !== 0x0f) return [low, at + 1];
    const marker = data[at + 1];
    if (marker >> 4 !== 0x1) throw new Error("an object's length is not an integer");
    const size = 1 << (marker & 0x0f);
    return [uint(at + 2, size), at + 2 + size];
  };

  const parse = (at: number): PlistValue => {
    if (at >= tableAt) throw new Error("an object lies outside the objects");
    const marker = data[at];
    const high = marker >> 4;
    const low = marker & 0x0f;
    switch (high) {
      case 0x0:
        if (marker === 0x00) return null;
        if (marker === 0x08) return false;
        if (marker === 0x09) return true;
        break;
      case 0x1: {
        const size = 1 << low;
        if (size === 8) {
          const value = data.readBigInt64BE(at + 1);
          return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;
        }
        if (size === 16) return data.readBigInt64BE(at + 9);
        return uint(at + 1, size);
      }
      case 0x2:
        if (low === 2) return data.readFloatBE(at + 1);
        if (low === 3) return data.readDoubleBE(at + 1);
        break;
      case 0x3:
        if (low === 3) return new Date((data.readDoubleBE(at + 1) + APPLE_EPOCH_S) * 1000);
        break;
      case 0x4: {
        const [length, start] = lengthAt(at);
        return Buffer.from(data.subarray(start, start + length));
      }
      case 0x5: {
        const [length, start] = lengthAt(at);
        return data.subarray(start, start + length).toString("latin1");
      }
      case 0x6: {
        const [length, start] = lengthAt(at);
        const bytes = Buffer.from(data.subarray(start, start + length * 2));
        return bytes.swap16().toString("utf16le");
      }
      case 0x8:
        return new PlistUid(uint(at + 1, low + 1));
      case 0xa:
      case 0xc: {
        const [length, start] = lengthAt(at);
        return Array.from({ length }, (_, i) => object(uint(start + i * refSize, refSize)));
      }
      case 0xd: {
        const [length, start] = lengthAt(at);
        const dict: { [key: string]: PlistValue } = {};
        for (let i = 0; i < length; i++) {
          const key = object(uint(start + i * refSize, refSize));
          if (typeof key !== "string") throw new Error("a dictionary has a key that is not a string");
          dict[key] = object(uint(start + (length + i) * refSize, refSize));
        }
        return dict;
      }
    }
    throw new Error(`it holds an object of a kind this reader does not know (0x${marker.toString(16)})`);
  };

  return object(top);
}

/** The value at `key` of a dictionary, or undefined when `value` is not a dictionary or has none. */
export function plistField(value: PlistValue | undefined, key: string): PlistValue | undefined {
  return isDict(value) ? value[key] : undefined;
}

export function isDict(value: PlistValue | undefined): value is { [key: string]: PlistValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date) && !Buffer.isBuffer(value) && !(value instanceof PlistUid);
}
