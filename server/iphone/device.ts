// The owner's iPhone as this Mac sees it (docs/iphone.md), asking nothing of anyone: which paired iPhone it is (Xcode's
// devicectl: IPHONE_UDID in .env.local, else the one physical iPhone paired with this Mac), whether it is connected now,
// by cable or on the network (usbmuxd, usbmux.ts), and whether it is unlocked (the phone itself over the cable, lock.ts;
// else devicectl). A run on the phone starts only when it is both; agent-device (agentDevice.ts) refuses a locked phone anyway, so this is how a job knows
// to wait. devicectl's tunnelState is no sign of the cable: it says only whether CoreDevice's tunnel is up this moment, and
// the tunnel comes up when something asks the phone (a lockState read, agent-device) and goes when idle, so a phone on
// the cable for hours reads `disconnected` until something asks. It is the sign of a phone on the network that usbmuxd
// does not list: usbmuxd lists one on Wi-Fi only while its "Show this iPhone when on Wi-Fi" is on, and CoreDevice
// reaches it without, so a phone whose tunnel is up and that usbmuxd does not list is connected, on the network.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Data, Effect } from "effect";
import { envSetting } from "../dataHome.ts";
import { sameUdid } from "./cable.ts";
import { unlockedOverCable } from "./lock.ts";
import { type Attached, attachedPhones } from "./usbmux.ts";

export class DeviceUnreadable extends Data.TaggedError("DeviceUnreadable")<{ readonly message: string }> {}

/** A paired iPhone, as devicectl lists it. */
export interface PairedPhone {
  udid: string;
  name: string;
}

/** A paired iPhone as devicectl lists it, with whether CoreDevice's tunnel to it is up this moment. */
export interface ListedPhone extends PairedPhone {
  tunnel: boolean;
}

/** A paired iPhone and whether it is reachable now: on the cable, or on the network, as usbmuxd (else devicectl's tunnel) says. */
export interface PhoneConnection extends PairedPhone {
  connected: boolean;
  /** `cable` when usbmuxd lists it by USB (whether or not it is on the network too), else `network`; null when not connected. */
  transport: "cable" | "network" | null;
}

export interface PhoneState extends PhoneConnection {
  /** Unlocked now (phoneUnlocked: no passcode needed). Only read when connected. */
  unlocked: boolean;
}

/** The `result` in what devicectl wrote; throws on a file it did not finish (stopped part way). */
export const resultIn = (text: string): unknown => (JSON.parse(text) as { result: unknown }).result;

/** Runs `xcrun devicectl <args> --json-output <file>`: its `result`. */
const devicectl = (args: string[]): Effect.Effect<unknown, DeviceUnreadable> =>
  Effect.acquireUseRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "life-archive-devicectl-"))),
    (folder) =>
      Effect.callback<unknown, DeviceUnreadable>((resume, signal) => {
        const out = join(folder, "out.json");
        execFile("/usr/bin/xcrun", ["devicectl", ...args, "--json-output", out, "--quiet"], { signal, timeout: 30_000 }, (error) => {
          readFile(out, "utf8").then(resultIn).then(
            (result) => resume(Effect.succeed(result)),
            () => resume(Effect.fail(new DeviceUnreadable({ message: `devicectl ${args.slice(0, 3).join(" ")} gave no answer${error ? `: ${error.message.split("\n")[0]}` : ""} (is Xcode installed?)` }))),
          );
        });
      }),
    (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
  );

/** The physical iPhones devicectl lists in `result` (devicectl list devices). */
export function pairedPhones(result: unknown): ListedPhone[] {
  const devices = ((result as { devices?: unknown[] })?.devices ?? []) as Array<Record<string, Record<string, unknown> | undefined>>;
  return devices
    .filter((device) => device.hardwareProperties?.reality === "physical" && device.hardwareProperties?.platform === "iOS" && device.connectionProperties?.pairingState === "paired")
    .map((device) => ({
      udid: String(device.hardwareProperties?.udid ?? ""),
      name: String(device.deviceProperties?.name ?? ""),
      tunnel: device.connectionProperties?.tunnelState === "connected",
    }))
    .filter((phone) => phone.udid !== "");
}

/** The phone a run uses: IPHONE_UDID's, else the one paired; null when there is none, or several and none named. */
export function choosePhone<Phone extends PairedPhone>(phones: readonly Phone[], named: string | undefined = envSetting("IPHONE_UDID")): Phone | null {
  if (named) return phones.find((phone) => phone.udid === named) ?? null;
  return phones.length === 1 ? phones[0]! : null;
}

/**
 * Whether the connected phone `udid` is unlocked now: asked of the phone over the cable, which answers within a second
 * or two of being plugged in and is what the cable trigger waits for the unlock by (lock.ts), else of devicectl (the
 * phone on the network, or no libimobiledevice on this Mac).
 */
export const phoneUnlocked = (udid: string): Effect.Effect<boolean, DeviceUnreadable> =>
  unlockedOverCable(udid).pipe(
    Effect.catch(() => Effect.map(devicectl(["device", "info", "lockState", "--device", udid]), (lock) => (lock as { passcodeRequired?: boolean } | null)?.passcodeRequired === false)),
  );

/**
 * How `phone` is connected, from usbmuxd's list of what is attached now: the cable wins over the network. A phone
 * usbmuxd does not list is on the network when CoreDevice's tunnel to it is up (see the top of this file).
 */
export function connectionOf({ udid, name, tunnel }: ListedPhone, attached: readonly Attached[]): PhoneConnection {
  const ways = attached.filter((device) => sameUdid(device.udid) === sameUdid(udid)).map((device) => device.connection);
  const transport = ways.includes("USB") ? "cable" : ways.includes("Network") || tunnel ? "network" : null;
  return { udid, name, connected: transport !== null, transport };
}

/** The iPhone a run uses, of those paired with this Mac, connected or not; asks nothing of the phone. */
export const ownersPhone: Effect.Effect<ListedPhone, DeviceUnreadable> = Effect.gen(function* () {
  const phones = pairedPhones(yield* devicectl(["list", "devices"]));
  const phone = choosePhone(phones);
  if (!phone) {
    return yield* new DeviceUnreadable({
      message: phones.length === 0 ? "no iPhone is paired with this Mac (connect it by cable once and tap Trust)" : `${phones.length} iPhones are paired with this Mac: name one as IPHONE_UDID in .env.local`,
    });
  }
  return phone;
});

/** The iPhone a run uses, and whether it is connected (by cable or on the network); asks nothing of the phone. */
export const phoneConnection: Effect.Effect<PhoneConnection, DeviceUnreadable> = Effect.gen(function* () {
  const phone = yield* ownersPhone;
  const attached = yield* attachedPhones().pipe(Effect.mapError(({ message }) => new DeviceUnreadable({ message })));
  return connectionOf(phone, attached);
});

/** The iPhone a run uses, whether it is connected, and whether it is unlocked. */
export const phoneState: Effect.Effect<PhoneState, DeviceUnreadable> = Effect.gen(function* () {
  const phone = yield* phoneConnection;
  if (!phone.connected) return { ...phone, unlocked: false };
  return { ...phone, unlocked: yield* phoneUnlocked(phone.udid) };
});
