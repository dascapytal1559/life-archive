// The friend map module's command (README.md): `npm run module -- friend-map <word> [its arguments]`.
//
//   extract-wechat ...        WeChat's own files out of an iPhone backup, for the wechat-ios import
//                             (connectors/wechat-ios/extract.ts)
//   extract-calls ...         the phone's call history out of an encrypted iPhone backup, for the call-history
//                             imports (connectors/call-history/extract.ts)
//   take-from-backup ...      files out of an iPhone backup, encrypted or not, by domain and path, for the imports
//                             with no command of their own (connectors/takeFromBackup.ts)
//   iphone-backup-password ...  the encrypted iPhone backup's password: save it in the Keychain, check it opens the
//                             backup, forget it (connectors/backupPasswordCommand.ts)
//   iphone-backup-volume-password ...  the password of the encrypted volume the backups are on, for the top-up to
//                             unlock it: save it in the Keychain, forget it (jobs/iphoneTopup/volumeCommand.ts)
//   whatsapp-mac-calls ...    the Mac WhatsApp app's calls into the archive, and its launchd agent
//                             (connectors/whatsapp-db/macCalls.ts)
//   site-host-exports ...     the site host's exports, the Mac's side: a run, status, setup, nudge, install
//                             (jobs/site-host-exports.ts)
//   mac-exports ...           the exports made on this Mac, in its export browser: a run, status, setup, nudge, the
//                             browser for the captain, install (jobs/mac-exports.ts)
//   mac-imports ...           this Mac's calls and Messages into the archive, and its launchd agent
//                             (jobs/mac-imports.ts)
//   iphone-topup ...          a top-up of the iPhone's backup over the cable, then the imports that read it, for the
//                             iPhone's cable trigger (jobs/iphone-topup.ts)
//
// Each word hands on to its file, which says what it takes at its top: the rest of the arguments, the input and output
// and the exit are that file's, as when it is run by itself (commandWords.ts, which says why it is a process of its
// own). The word is the first that is no option, wherever `--data <dir>` (sdk/command.ts's) stands; with none, or one
// it does not know, it says its usage. The people, the imports and the rest of friend map's commands are the archive's
// (`npm run archive -- person ...`, server/commands.ts). A module's command: sdk/command.ts first (the pinned Node, the
// settings).

import "life-archive/sdk/command.ts";
import { asked, fileOf, handOn, USAGE } from "./commandWords.ts";

const ask = asked(process.argv.slice(2));
if (ask && "word" in ask) handOn(fileOf(ask.word), ask.rest);
else {
  console.log(USAGE);
  if (ask !== undefined && ask.given !== "help") process.exitCode = 1;
}
