// A FIT file (Garmin's Flexible and Interoperable data Transfer format, https://developer.garmin.com/fit/protocol/)
// read into its messages, and nothing more: which message each is (its global number) and its fields by number, each
// value raw (not scaled), with a base type's "invalid" value as null. What the messages mean is activity.ts's.
//
// The format, as read here: a header (12 or 14 bytes: its size, protocol and profile versions, the data's size, ".FIT"
// and, at 14, its own CRC), then records, then the file's CRC over everything before it. A record is a definition
// (which global message a local type 0-15 now stands for, its byte order and its fields' numbers, sizes and base types,
// and developer fields' sizes) or data of a local type defined before; a compressed-timestamp header carries a data
// record's time as an offset from the last full timestamp. Developer fields are skipped by their size; a field whose
// size is not a whole number of its base type's is kept as bytes. FIT files may be chained one after another: each is
// read. A file whose CRC is wrong, or that ends inside a record, is refused: a download cut short is never half-read.

/** One message: its global number (FIT's profile: 0 file_id, 18 session, 20 record, 23 device_info, ...) and fields by number. */
export interface FitMessage {
  num: number;
  fields: Record<number, FitValue>;
}

/** A field's value: a number, several (an array field), a string, bytes, or null when FIT's invalid value says none. */
export type FitValue = number | number[] | string | Uint8Array | null;

/** Why a file is not one this reader takes. */
export class FitError extends Error {}

/** The timestamp field, every message's 253. */
export const TIMESTAMP = 253;

/** FIT's epoch, 1989-12-31T00:00:00Z, in Unix seconds: a FIT timestamp plus this is Unix time. */
export const FIT_EPOCH_S = 631_065_600;

interface BaseType {
  size: number;
  invalid: number | bigint | null;
  read: (view: DataView, at: number, little: boolean) => number | bigint;
}

/** The base types, by their number with the endian bit (0x80) cleared. */
const BASE_TYPES: Record<number, BaseType> = {
  0x00: { size: 1, invalid: 0xff, read: (v, at) => v.getUint8(at) }, // enum
  0x01: { size: 1, invalid: 0x7f, read: (v, at) => v.getInt8(at) }, // sint8
  0x02: { size: 1, invalid: 0xff, read: (v, at) => v.getUint8(at) }, // uint8
  0x03: { size: 2, invalid: 0x7fff, read: (v, at, le) => v.getInt16(at, le) }, // sint16
  0x04: { size: 2, invalid: 0xffff, read: (v, at, le) => v.getUint16(at, le) }, // uint16
  0x05: { size: 4, invalid: 0x7fffffff, read: (v, at, le) => v.getInt32(at, le) }, // sint32
  0x06: { size: 4, invalid: 0xffffffff, read: (v, at, le) => v.getUint32(at, le) }, // uint32
  0x07: { size: 1, invalid: null, read: (v, at) => v.getUint8(at) }, // string
  0x08: { size: 4, invalid: null, read: (v, at, le) => v.getFloat32(at, le) }, // float32
  0x09: { size: 8, invalid: null, read: (v, at, le) => v.getFloat64(at, le) }, // float64
  0x0a: { size: 1, invalid: 0x00, read: (v, at) => v.getUint8(at) }, // uint8z
  0x0b: { size: 2, invalid: 0x0000, read: (v, at, le) => v.getUint16(at, le) }, // uint16z
  0x0c: { size: 4, invalid: 0x00000000, read: (v, at, le) => v.getUint32(at, le) }, // uint32z
  0x0d: { size: 1, invalid: null, read: (v, at) => v.getUint8(at) }, // byte
  0x0e: { size: 8, invalid: 0x7fffffffffffffffn, read: (v, at, le) => v.getBigInt64(at, le) }, // sint64
  0x0f: { size: 8, invalid: 0xffffffffffffffffn, read: (v, at, le) => v.getBigUint64(at, le) }, // uint64
  0x10: { size: 8, invalid: 0n, read: (v, at, le) => v.getBigUint64(at, le) }, // uint64z
};

interface Definition {
  num: number;
  little: boolean;
  fields: Array<{ num: number; size: number; type: number }>;
  /** The bytes of its developer fields, skipped. */
  developerBytes: number;
}

/** FIT's CRC-16, over `bytes` from `crc`. */
export function fitCrc(bytes: Uint8Array, crc = 0): number {
  const table = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
  for (const byte of bytes) {
    let tmp = table[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[byte & 0xf];
    tmp = table[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[(byte >> 4) & 0xf];
  }
  return crc;
}

/** Whether bytes start as a FIT file: its header's size (12 or 14) and ".FIT" signature. */
export function isFit(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && (bytes[0] === 12 || bytes[0] === 14) && Buffer.from(bytes.subarray(8, 12)).toString("latin1") === ".FIT";
}

/** Every message of the FIT file (or chain of files) `bytes`, in order; a FitError when it is not one whole. */
export function readFit(bytes: Uint8Array): FitMessage[] {
  const messages: FitMessage[] = [];
  let at = 0;
  while (at < bytes.length) {
    const file = bytes.subarray(at);
    if (!isFit(file)) throw new FitError(at === 0 ? "not a FIT file" : "something that is not a FIT file follows one");
    const headerSize = file[0];
    const dataSize = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(4, true);
    const end = headerSize + dataSize;
    if (file.length < end + 2) throw new FitError("the FIT file ends before its records do");
    if (fitCrc(file.subarray(0, end + 2)) !== 0) throw new FitError("the FIT file's checksum is wrong");
    messages.push(...records(file.subarray(headerSize, end)));
    at += end + 2;
  }
  return messages;
}

/** The messages of one file's records. */
function records(data: Uint8Array): FitMessage[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const definitions = new Map<number, Definition>();
  const messages: FitMessage[] = [];
  let lastTimestamp: number | null = null;
  let at = 0;
  const need = (n: number) => {
    if (at + n > data.length) throw new FitError("a FIT record runs past the file's end");
  };
  while (at < data.length) {
    const header = data[at++];
    if (header & 0x80) {
      // A compressed timestamp: local type in bits 5-6, the time's low five bits in bits 0-4.
      const definition = definitions.get((header >> 5) & 0x03);
      if (!definition) throw new FitError("a FIT record of a local type never defined");
      if (lastTimestamp === null) throw new FitError("a compressed timestamp with no timestamp before it");
      const offset = header & 0x1f;
      let timestamp: number = (lastTimestamp & ~0x1f) + offset;
      if (offset < (lastTimestamp & 0x1f)) timestamp += 0x20;
      lastTimestamp = timestamp;
      const message = dataMessage(definition);
      message.fields[TIMESTAMP] = timestamp;
      messages.push(message);
      continue;
    }
    const local = header & 0x0f;
    if (header & 0x40) {
      need(5);
      const little = data[at + 1] === 0;
      const num = view.getUint16(at + 2, little);
      const count = data[at + 4];
      at += 5;
      need(count * 3);
      const fields = Array.from({ length: count }, (_, i) => ({ num: data[at + i * 3], size: data[at + i * 3 + 1], type: data[at + i * 3 + 2] & 0x1f }));
      at += count * 3;
      let developerBytes = 0;
      if (header & 0x20) {
        need(1);
        const developer = data[at++];
        need(developer * 3);
        for (let i = 0; i < developer; i++) developerBytes += data[at + i * 3 + 1];
        at += developer * 3;
      }
      definitions.set(local, { num, little, fields, developerBytes });
      continue;
    }
    const definition = definitions.get(local);
    if (!definition) throw new FitError("a FIT record of a local type never defined");
    const message = dataMessage(definition);
    const timestamp: FitValue | undefined = message.fields[TIMESTAMP];
    if (typeof timestamp === "number") lastTimestamp = timestamp;
    messages.push(message);
  }
  return messages;

  /** Reads a data record of `definition` at `at`, moving past it. */
  function dataMessage(definition: Definition): FitMessage {
    const fields: Record<number, FitValue> = {};
    for (const field of definition.fields) {
      need(field.size);
      fields[field.num] = valueOf(view, data, at, field, definition.little);
      at += field.size;
    }
    need(definition.developerBytes);
    at += definition.developerBytes;
    return { num: definition.num, fields };
  }
}

/** A field's value at `at`: one reading, several, a string, or bytes; null when every reading is the invalid one. */
function valueOf(view: DataView, data: Uint8Array, at: number, field: { size: number; type: number }, little: boolean): FitValue {
  const base = BASE_TYPES[field.type];
  if (field.type === 0x07) {
    const raw = data.subarray(at, at + field.size);
    const end = raw.indexOf(0);
    const text = Buffer.from(end < 0 ? raw : raw.subarray(0, end)).toString("utf8");
    return text === "" ? null : text;
  }
  if (!base || field.type === 0x0d || field.size % base.size !== 0) return data.slice(at, at + field.size);
  const count = field.size / base.size;
  const values: Array<number | null> = [];
  for (let i = 0; i < count; i++) {
    const raw = base.read(view, at + i * base.size, little);
    const invalid = base.invalid !== null && raw === base.invalid;
    values.push(invalid || (typeof raw === "number" && Number.isNaN(raw)) ? null : Number(raw));
  }
  if (count === 1) return values[0];
  return values.every((v) => v === null) ? null : values.map((v) => v ?? Number.NaN);
}
