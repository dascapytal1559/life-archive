// What the top-up reads of diskutil's answer about the volume its backups are on (volume.ts), from diskutil's own
// answers on macOS 26 about a made-up encrypted volume on a scratch disk image: the real one was found locked after
// each restart and replug, and a misread answer would leave every backup unstarted.

import { describe, expect, it } from "vitest";
import { volumeStateFrom } from "./volume.ts";

const head = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n';

/** `diskutil info -plist "Made-up Backup"` of the locked volume, its keys cut to these (diskutil's order). */
const LOCKED = `${head}\t<key>APFSContainerReference</key>\n\t<string>disk9</string>\n\t<key>APFSPhysicalStores</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>APFSPhysicalStore</key>\n\t\t\t<string>disk8s1</string>\n\t\t</dict>\n\t</array>
\t<key>DeviceIdentifier</key>\n\t<string>disk9s2</string>\n\t<key>DiskUUID</key>\n\t<string>FE31CD1C-4F07-48EC-BDA6-BD9A2B4B69F3</string>\n\t<key>Encryption</key>\n\t<true/>\n\t<key>EncryptionThisVolumeProper</key>\n\t<true/>
\t<key>FileVault</key>\n\t<true/>\n\t<key>Locked</key>\n\t<true/>\n\t<key>MountPoint</key>\n\t<string></string>\n\t<key>VolumeName</key>\n\t<string>Made-up Backup</string>\n\t<key>VolumeUUID</key>\n\t<string>FE31CD1C-4F07-48EC-BDA6-BD9A2B4B69F3</string>\n</dict>\n</plist>\n`;

describe("diskutil's answer about the volume", () => {
  it("reads a locked volume's UUID, an unlocked one as unlocked, and no such volume as none", () => {
    expect(volumeStateFrom(LOCKED)).toEqual({ uuid: "FE31CD1C-4F07-48EC-BDA6-BD9A2B4B69F3", locked: true });
    const unlocked = LOCKED.replace("<key>Locked</key>\n\t<true/>", "<key>Locked</key>\n\t<false/>").replace("<string></string>", "<string>/Volumes/Made-up Backup</string>");
    expect(volumeStateFrom(unlocked)).toEqual({ uuid: "FE31CD1C-4F07-48EC-BDA6-BD9A2B4B69F3", locked: false });
    // `diskutil info -plist "Made-up Backup"` with the disk image detached, which exits 1.
    const none = `${head}\t<key>Error</key>\n\t<true/>\n\t<key>ErrorMessage</key>\n\t<string>Could not find disk: Made-up Backup</string>\n\t<key>ExitCode</key>\n\t<integer>1</integer>\n</dict>\n</plist>\n`;
    expect(volumeStateFrom(none)).toBeNull();
  });
});
