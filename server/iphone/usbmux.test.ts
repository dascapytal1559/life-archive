// usbmuxd's list of attached phones, over a made-up usbmuxd on a socket of its own: the answer read as usbmuxd writes
// it (a phone attached by USB and found on the network at once is listed twice), and no answer is a failure, never an
// empty list; and the phones on the cable as it says each comes and goes (cable.ts).

import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { watchCable } from "./cable.ts";
import { attachedIn, attachedPhones, comings, parsePlist } from "./usbmux.ts";

const PHONE = "00008150-000A1B2C3D4E5F60";

/** ListDevices' answer, in the shape macOS's usbmuxd writes it. */
const ANSWER = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>DeviceList</key>
	<array>
		<dict>
			<key>DeviceID</key>
			<integer>17</integer>
			<key>MessageType</key>
			<string>Attached</string>
			<key>Properties</key>
			<dict>
				<key>ConnectionType</key>
				<string>Network</string>
				<key>EscapedFullServiceName</key>
				<string>02:00:00:00:00:01@fe80::1-supportsRP-26._apple-mobdev2._tcp.local.</string>
				<key>NetworkAddress</key>
				<data>
				EAIAAAAAAAA=
				</data>
				<key>SerialNumber</key>
				<string>${PHONE}</string>
			</dict>
		</dict>
		<dict>
			<key>DeviceID</key>
			<integer>16</integer>
			<key>MessageType</key>
			<string>Attached</string>
			<key>Properties</key>
			<dict>
				<key>ConnectionSpeed</key>
				<integer>480000000</integer>
				<key>ConnectionType</key>
				<string>USB</string>
				<key>SerialNumber</key>
				<string>${PHONE}</string>
			</dict>
		</dict>
	</array>
</dict>
</plist>
`;

describe("usbmuxd's list", () => {
  it("reads a property list's values", () => {
    expect(parsePlist('<plist version="1.0"><dict><key>a &amp; b</key><array><string>x &lt;y&gt;</string><integer>-3</integer><real>1.5</real><true/><false/><string/><dict/><array/></array></dict></plist>'))
      .toEqual({ "a & b": ["x <y>", -3, 1.5, true, false, "", {}, []] });
    expect(() => parsePlist("<dict></dict>")).toThrow("not a property list");
    expect(() => parsePlist('<plist version="1.0"><dict><key>a</key><string>b</dict></plist>')).toThrow();
  });

  it("is each attached phone and how: by USB (the cable) or on the network", () => {
    expect(attachedIn(parsePlist(ANSWER))).toEqual([{ udid: PHONE, connection: "Network" }, { udid: PHONE, connection: "USB" }]);
    expect(attachedIn(parsePlist('<plist version="1.0"><dict><key>DeviceList</key><array/></dict></plist>'))).toEqual([]);
    expect(() => attachedIn(parsePlist('<plist version="1.0"><dict><key>Number</key><integer>2</integer></dict></plist>'))).toThrow("no DeviceList");
  });
});

describe("asking usbmuxd", () => {
  let folder: string;
  let server: Server | null = null;
  beforeEach(async () => (folder = await mkdtemp(join(tmpdir(), "usbmux-"))));
  afterEach(async () => {
    await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
    server = null;
    await rm(folder, { recursive: true, force: true });
  });

  /**
   * A made-up usbmuxd on its own socket: it answers a ListDevices request with `answer`, in two pieces; or, when `cut`,
   * sends only part of the answer's header and closes the connection (usbmuxd restarting as it answers).
   */
  const usbmuxd = (answer: string, cut = false) =>
    new Promise<string>((ready) => {
      const socket = join(folder, "usbmuxd");
      server = createServer((link) => {
        let asked = Buffer.alloc(0);
        link.on("data", (chunk) => {
          asked = Buffer.concat([asked, chunk]);
          if (asked.length < 16 || asked.length < asked.readUInt32LE(0)) return;
          expect(asked.subarray(4, 12)).toEqual(Buffer.from([1, 0, 0, 0, 8, 0, 0, 0]));
          expect(asked.subarray(16).toString()).toContain("<string>ListDevices</string>");
          const body = Buffer.from(answer);
          const head = Buffer.alloc(16);
          head.writeUInt32LE(16 + body.length, 0);
          head.writeUInt32LE(1, 4);
          head.writeUInt32LE(8, 8);
          head.writeUInt32LE(asked.readUInt32LE(12), 12);
          const whole = Buffer.concat([head, body]);
          if (cut) return void link.end(whole.subarray(0, 6));
          link.write(whole.subarray(0, 40));
          setTimeout(() => link.end(whole.subarray(40)), 10);
        });
      }).listen(socket, () => ready(socket));
    });

  it.live("lists the phones it answers with", () =>
    Effect.gen(function* () {
      const socket = yield* Effect.promise(() => usbmuxd(ANSWER));
      expect(yield* attachedPhones(socket)).toEqual([{ udid: PHONE, connection: "Network" }, { udid: PHONE, connection: "USB" }]);
    }));

  it.live("fails, never lists nothing, when there is no usbmuxd or its answer is not a list", () =>
    Effect.gen(function* () {
      const missing = yield* Effect.flip(attachedPhones(join(folder, "none")));
      expect(missing.message).toMatch(/^usbmuxd \(.*none\) gave no list of phones: .*ENOENT/);
      const socket = yield* Effect.promise(() => usbmuxd('<plist version="1.0"><dict><key>Number</key><integer>2</integer></dict></plist>'));
      expect((yield* Effect.flip(attachedPhones(socket))).message).toMatch(/no DeviceList$/);
    }));

  it.live("fails at once when usbmuxd closes the connection before a whole answer", () =>
    Effect.gen(function* () {
      const socket = yield* Effect.promise(() => usbmuxd(ANSWER, true));
      const started = Date.now();
      expect((yield* Effect.flip(attachedPhones(socket))).message).toMatch(/closed the connection before a whole answer$/);
      expect(Date.now() - started).toBeLessThan(4_000);
    }));

  /** A message as usbmuxd sends a listener. */
  const message = (dict: string) => {
    const body = Buffer.from(`<plist version="1.0"><dict>${dict}</dict></plist>`);
    const head = Buffer.alloc(16);
    head.writeUInt32LE(16 + body.length, 0);
    head.writeUInt32LE(1, 4);
    head.writeUInt32LE(8, 8);
    return Buffer.concat([head, body]);
  };
  const came = (id: number, by: string) =>
    message(`<key>MessageType</key><string>Attached</string><key>DeviceID</key><integer>${id}</integer><key>Properties</key><dict><key>ConnectionType</key><string>${by}</string><key>SerialNumber</key><string>${PHONE}</string></dict>`);
  const went = (id: number) => message(`<key>MessageType</key><string>Detached</string><key>DeviceID</key><integer>${id}</integer>`);

  it.live("says each phone as it is plugged in, unplugged and plugged in again, and takes up again after usbmuxd restarts", () =>
    Effect.scoped(Effect.gen(function* () {
      const links: Socket[] = [];
      const socket = join(folder, "usbmuxd");
      yield* Effect.promise(() => new Promise<void>((ready) => {
        server = createServer((link) => {
          link.once("data", () => {
            links.push(link);
            link.write(message("<key>MessageType</key><string>Result</string><key>Number</key><integer>0</integer>"));
            // On the network all along, which is not the cable; on the cable as the second listener comes.
            link.write(came(1, "Network"));
            if (links.length === 2) link.write(came(1, "USB"));
          });
        }).listen(socket, ready);
      }));
      const key = PHONE.replaceAll("-", "");
      const cable = yield* watchCable(comings(socket));
      const listening = () => links.at(-1)!;
      while (links.length === 0) yield* Effect.sleep(1);
      expect((yield* cable.now).size).toBe(0);
      // A message in two pieces, then two in one.
      const first = came(16, "USB");
      listening().write(first.subarray(0, 30));
      listening().write(first.subarray(30));
      const plugIn = (yield* cable.until((phones) => phones.has(key))).get(key);
      listening().write(Buffer.concat([went(16), came(17, "USB")]));
      const again = (yield* cable.until((phones) => phones.has(key) && phones.get(key) !== plugIn)).get(key);
      listening().write(went(17));
      yield* cable.until((phones) => !phones.has(key));
      listening().destroy();
      expect((yield* cable.until((phones) => phones.has(key))).get(key)).not.toBe(again);
    })));
});
