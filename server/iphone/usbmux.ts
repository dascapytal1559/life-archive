// Which iPhones are attached to this Mac right now, and how, as usbmuxd says: the daemon (Apple's on macOS,
// libimobiledevice's on Linux) every program that talks to a phone over its cable goes through, idevicebackup2 and
// idevice_id among them. One ListDevices request on its socket, answered at once and asking nothing of the phone: each
// attached phone's UDID and whether it is attached by USB (the cable) or found on the network. Unlike devicectl's
// tunnelState (device.ts), which says only whether CoreDevice's tunnel happens to be up, and that comes up on demand and
// goes when idle, this is the cable itself. And, beside asking once, a Listen that says each phone as it comes and goes
// (`comings`), which cable.ts keeps.

import { connect } from "node:net";
import { Cause, Data, Effect, Queue, Stream } from "effect";

/** usbmuxd's socket, on macOS and Linux alike. */
export const USBMUXD_SOCKET = "/var/run/usbmuxd";

export class UsbmuxUnreadable extends Data.TaggedError("UsbmuxUnreadable")<{ readonly message: string }> {}

/** A phone usbmuxd lists: its UDID, and `USB` (the cable) or `Network`. */
export interface Attached {
  udid: string;
  connection: string;
}

/** The values of an XML property list (`<plist>`), as usbmuxd writes them: dicts, arrays, strings, numbers, booleans; data and dates kept as their text. */
export function parsePlist(xml: string): unknown {
  const tokens = [...xml.matchAll(/<(\/?)([a-z]+)\b[^>]*?(\/)?>|([^<]+)/g)].filter((token) => token[4] === undefined || token[4].trim() !== "");
  let at = tokens.findIndex((token) => token[2] === "plist" && token[1] === "") + 1;
  if (at === 0) throw new Error("not a property list");
  const text = (): string => {
    const token = tokens[at];
    if (token?.[4] === undefined) return "";
    at++;
    return token[4].replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[name]!);
  };
  const close = (tag: string) => {
    if (tokens[at]?.[1] !== "/" || tokens[at]?.[2] !== tag) throw new Error(`expected </${tag}>`);
    at++;
  };
  const value = (): unknown => {
    const token = tokens[at++];
    if (!token || token[1] === "/" || !token[2]) throw new Error("expected a value");
    const tag = token[2];
    const empty = token[3] !== undefined;
    if (tag === "true" || tag === "false") return (empty || close(tag), tag === "true");
    if (tag === "dict") {
      const dict: Record<string, unknown> = {};
      if (empty) return dict;
      while (tokens[at]?.[1] !== "/") {
        if (tokens[at++]?.[2] !== "key") throw new Error("expected <key>");
        const key = text();
        close("key");
        dict[key] = value();
      }
      return (close("dict"), dict);
    }
    if (tag === "array") {
      const array: unknown[] = [];
      if (empty) return array;
      while (tokens[at]?.[1] !== "/") array.push(value());
      return (close("array"), array);
    }
    if (empty) return tag === "integer" || tag === "real" ? 0 : "";
    const content = text();
    close(tag);
    if (tag === "integer" || tag === "real") return Number(content);
    if (tag === "string" || tag === "data" || tag === "date") return content;
    throw new Error(`unknown <${tag}>`);
  };
  return value();
}

/** The phones in usbmuxd's answer to ListDevices. */
export function attachedIn(answer: unknown): Attached[] {
  const list = (answer as { DeviceList?: unknown } | null)?.DeviceList;
  if (!Array.isArray(list)) throw new Error("usbmuxd's answer has no DeviceList");
  return list
    .map((entry) => (entry as { Properties?: Record<string, unknown> } | null)?.Properties)
    .filter((properties) => typeof properties?.SerialNumber === "string" && typeof properties.ConnectionType === "string")
    .map((properties) => ({ udid: properties!.SerialNumber as string, connection: properties!.ConnectionType as string }));
}

/** usbmuxd's message: a 16-byte header (length, version 1, message 8 for a property list, a tag), then the list, here a request of `type`. */
const request = (type: "ListDevices" | "Listen"): Buffer => {
  const body = Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>' +
      `<key>MessageType</key><string>${type}</string><key>ClientVersionString</key><string>life-archive</string><key>ProgName</key><string>life-archive</string>` +
      "</dict></plist>\n",
  );
  const head = Buffer.alloc(16);
  head.writeUInt32LE(16 + body.length, 0);
  head.writeUInt32LE(1, 4);
  head.writeUInt32LE(8, 8);
  head.writeUInt32LE(1, 12);
  return Buffer.concat([head, body]);
};

/** The whole messages at the start of `bytes`, each read from its property list, and the bytes after them. */
function messagesIn(bytes: Buffer): { messages: unknown[]; rest: Buffer } {
  const messages: unknown[] = [];
  let rest = bytes;
  while (rest.length >= 16 && rest.length >= rest.readUInt32LE(0)) {
    const length = rest.readUInt32LE(0);
    if (length < 16) throw new Error("a message shorter than its header");
    messages.push(parsePlist(rest.subarray(16, length).toString("utf8")));
    rest = rest.subarray(length);
  }
  return { messages, rest };
}

/** The phones attached to this machine now, by asking usbmuxd on `socket`. */
export const attachedPhones = (socket: string = USBMUXD_SOCKET): Effect.Effect<Attached[], UsbmuxUnreadable> =>
  Effect.callback<Attached[], UsbmuxUnreadable>((resume) => {
    const failed = (why: string) => resume(Effect.fail(new UsbmuxUnreadable({ message: `usbmuxd (${socket}) gave no list of phones: ${why}` })));
    let answer = Buffer.alloc(0);
    const link = connect(socket, () => link.write(request("ListDevices")));
    link.setTimeout(5_000, () => (link.destroy(), failed("no answer in 5 s")));
    link.on("error", (error) => failed(error.message));
    link.on("close", () => failed("usbmuxd closed the connection before a whole answer"));
    link.on("data", (chunk) => {
      answer = Buffer.concat([answer, chunk]);
      try {
        const [list] = messagesIn(answer).messages;
        if (list === undefined) return;
        link.end();
        resume(Effect.succeed(attachedIn(list)));
      } catch (error) {
        link.destroy();
        failed((error as Error).message);
      }
    });
    return Effect.sync(() => link.destroy());
  });

/** A phone that came (by USB or on the network) or went, by usbmuxd's number for that attachment: each plug-in has a new one. */
export type Coming = { kind: "came"; attachment: number; phone: Attached } | { kind: "went"; attachment: number };

/** What one of usbmuxd's messages to a listener says of a phone; null for any other (its answer to Listen, a pairing). */
export function comingIn(message: unknown): Coming | null {
  const { MessageType: type, DeviceID: attachment, Properties: properties } = (message ?? {}) as { MessageType?: unknown; DeviceID?: unknown; Properties?: Record<string, unknown> };
  if (typeof attachment !== "number") return null;
  if (type === "Detached") return { kind: "went", attachment };
  if (type !== "Attached" || typeof properties?.SerialNumber !== "string" || typeof properties.ConnectionType !== "string") return null;
  return { kind: "came", attachment, phone: { udid: properties.SerialNumber, connection: properties.ConnectionType } };
}

/**
 * Each phone as it comes and goes, by listening to usbmuxd on `socket`: first those attached already, then each change
 * as it happens, costing nothing between. It ends only by failing, when there is no usbmuxd or it closed the connection
 * (a restart of it).
 */
export const comings = (socket: string = USBMUXD_SOCKET): Stream.Stream<Coming, UsbmuxUnreadable> =>
  Stream.callback<Coming, UsbmuxUnreadable>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const failed = (why: string) => Queue.failCauseUnsafe(queue, Cause.fail(new UsbmuxUnreadable({ message: `usbmuxd (${socket}) stopped saying which phones come and go: ${why}` })));
        let heard: Buffer = Buffer.alloc(0);
        const link = connect(socket, () => link.write(request("Listen")));
        link.on("error", (error) => failed(error.message));
        link.on("close", () => failed("it closed the connection"));
        link.on("data", (chunk) => {
          try {
            const { messages, rest } = messagesIn(Buffer.concat([heard, chunk]));
            heard = rest;
            for (const message of messages) {
              const coming = comingIn(message);
              if (coming) Queue.offerUnsafe(queue, coming);
            }
          } catch (error) {
            link.destroy();
            failed((error as Error).message);
          }
        });
        return link;
      }),
      (link) => Effect.sync(() => link.destroy()),
    ),
  );
