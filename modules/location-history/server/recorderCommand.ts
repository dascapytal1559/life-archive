// The recorder's command of `npm run archive` (sdk/server.ts's `commands`), which the archive's CLI hands on: the
// iPhone recorder's devices and their tokens (recorder.ts; docs/recorder-contract.md).
//
//   recorder issue <device>    a token for a new device, shown this once and kept only as its SHA-256
//   recorder list              every device: when it was made and last sent, what it delivered, and whether revoked
//   recorder revoke <device>   the device's token stops working at once; what it delivered stays
//   recorder check             whether the phone has gone quiet (recorderCheck.ts), for a script that asks on a schedule
//
// A device is checked against the table on every request, so one issued or revoked counts at once, with no restart.

import type { DatabaseSync } from "node:sqlite";
import { dateText, InvalidInputError, timeText } from "life-archive/sdk/server.ts";
import { RECORDER_EVENTS_API } from "../wire.ts";
import { checkRecorder, COUNTED, SILENT_MS, told, type Checked, type Finding } from "./recorderCheck.ts";
import { issueDevice, listDevices, revokeDevice } from "./recorder.ts";

/** The exit code of a check that tells something new: apart from 1, a command that failed. */
export const CHECK_TOLD = 3;

/** What `npm run archive` lists of it, among the structure commands. */
export const RECORDER_HELP = `  recorder issue <device>               a token for the iPhone recorder on a new device (iphone): shown this once, kept
                                        only as its SHA-256; the phone keeps it in its Keychain
  recorder list                         the recorder's devices: when each was made and last sent, by which version of the
                                        contract, what it delivered
  recorder revoke <device>              the device's token stops working at once; what it delivered stays
  recorder check                        whether the phone has gone quiet: places that came over an hour late, or over ${SILENT_MS / 3_600_000}
                                        hours of silence between 09:00 and 01:00, each told at most once a day. Exits 0
                                        with nothing new, ${CHECK_TOLD} when it tells something, 1 when it could not check`;

const when = (ms: number | null): string => (ms === null ? "never" : `${dateText(ms)} ${timeText(ms)}`);
const counted = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A length of time, as "1 h 23 min". */
const lasting = (ms: number): string => `${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;

/** A line of `recorder check`, its first word what a script may read: LATE or SILENT when told now, TOLD when it was within the day. */
export function findingLine({ name, lastUsedAt }: Checked, finding: Finding): string {
  if (finding.toldAt !== null) return `TOLD ${name}: ${finding.rule}, at ${when(finding.toldAt)}`;
  return finding.rule === "late"
    ? `LATE ${name}: ${counted(finding.places, "place")} came over an hour after being taken, the longest ${lasting(finding.longestMs)} after`
    : `SILENT ${name}: nothing since ${when(lastUsedAt)}, ${lasting(finding.countedMs)} of it between ${COUNTED.from} and ${COUNTED.to} (over ${SILENT_MS / 3_600_000} h is too long)`;
}

/** Runs `recorder <args>` over the module's database at `now`, printing with `print`; gives its exit code. */
export function recorderCommand(db: DatabaseSync, args: readonly string[], now: number, print: (line: string) => void = console.log): number {
  const [verb, name, ...rest] = args;
  if (rest.length > 0) throw new InvalidInputError(`recorder ${verb} takes one device's name\n\n${RECORDER_HELP}`);
  switch (verb) {
    case "issue": {
      if (!name) throw new InvalidInputError("name the device: recorder issue <device> (iphone)");
      const token = issueDevice(db, name, now);
      print(`A token for ${name}'s recorder. It is shown this once and kept nowhere: put it in the phone's recorder (its Keychain), and never commit, log or paste it elsewhere.`);
      print(`The phone sends to ${RECORDER_EVENTS_API} on this Mac's tailnet name.`);
      print("");
      print(token);
      return 0;
    }
    case "list": {
      if (name) throw new InvalidInputError("recorder list takes no name");
      const devices = listDevices(db);
      for (const d of devices) {
        const state = d.revokedAt === null ? "live" : `revoked ${when(d.revokedAt)}`;
        print(`${d.name}  ${state}  issued ${when(d.createdAt)}, last sent ${when(d.lastUsedAt)}${d.lastVersion === null ? "" : ` on version ${d.lastVersion}`}  ${counted(d.events, "event")} from ${counted(d.installations, "installation")}`);
      }
      print(devices.length === 0 ? "No device has a recorder token yet: recorder issue <device> makes one." : `${counted(devices.length, "device")}.`);
      return 0;
    }
    case "revoke": {
      if (!name) throw new InvalidInputError("name the device: recorder revoke <device>");
      revokeDevice(db, name, now);
      print(`${name}'s token is revoked and no longer works; what it delivered stays. recorder issue ${name} makes it a new one.`);
      return 0;
    }
    case "check": {
      if (name) throw new InvalidInputError("recorder check takes no name");
      const devices = checkRecorder(db, now);
      let code = 0;
      for (const device of devices) {
        if (device.findings.length === 0) print(device.lastUsedAt === null ? `NEW ${device.name}: not heard from yet` : `WELL ${device.name}: last heard from ${when(device.lastUsedAt)}`);
        for (const finding of device.findings) {
          print(findingLine(device, finding));
          if (finding.toldAt !== null) continue;
          told(db, device.id, finding.rule, now);
          code = CHECK_TOLD;
        }
      }
      if (devices.length === 0) print("NONE: no device has a live token");
      return code;
    }
    default:
      throw new InvalidInputError(`recorder takes issue, list, revoke or check\n\n${RECORDER_HELP}`);
  }
}
