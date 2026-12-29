// What starts the iPhone's cable trigger (onCable.ts) the moment the phone is plugged in: a launchd agent of its own,
// local.life-archive-iphone-plugged, that launchd starts when an iPhone's USB device appears on this Mac (and as the
// agent is loaded, at login too, when one is there already), so nothing at all runs while no phone is plugged in. Its
// program is plugged.c, which takes launchd's event and starts the trigger's agent; the file says why it is not the
// jobs' launcher. It reads nothing and needs no permission.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { usbEventPlist, type UsbDevice } from "../jobs.ts";
import { LAUNCHD_LABEL } from "./onCable.ts";

/** The agent; its program is named after it (jobs.ts's launcherPath). */
export const PLUGGED_LABEL = "local.life-archive-iphone-plugged";
/** Its program's source. */
export const PLUGGED_SOURCE = join(dirname(fileURLToPath(import.meta.url)), "plugged.c");
/** Every iPhone's USB device, as Apple numbers it: Apple's vendor id, and the one product id iPhones share (an iPad's is another). */
export const IPHONE_USB: UsbDevice = { vendor: 0x05ac, product: 0x12a8 };

export function pluggedPlist({ repo, logFile, starts = LAUNCHD_LABEL }: { repo: string; logFile: string; starts?: string }): string {
  return usbEventPlist({
    label: PLUGGED_LABEL,
    comment: `Starts the iPhone's cable trigger (${starts}) when an iPhone is plugged into this Mac (${repo}, server/iphone/plugged.c; docs/iphone.md's "On the cable"). It needs no permission. Written by npm run iphone -- install.`,
    program: [starts],
    repo,
    path: "/usr/bin:/bin",
    logFile,
  }, IPHONE_USB);
}
