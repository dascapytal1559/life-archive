import type { ChatManifest } from "../../events.ts";

export const manifest: ChatManifest = {
  id: "call-history",
  label: "Phone and FaceTime calls",
  platform: "phone",
  sourceKind: "app-db",
  capabilities: { history: true, sync: false, send: false },
  needs: ["app-data-access"],
  description:
    "The phone's call history (phone and FaceTime calls): a copy of CallHistory.storedata, as iCloud keeps it on the Mac " +
    "in ~/Library/Application Support/CallHistoryDB/ or as an encrypted iPhone backup holds it (npm run module -- friend-map extract-calls; the iPhone's top-up, when it runs, imports it too), " +
    "with names from the address book (the Mac's Contacts, or the iPhone's AddressBook.sqlitedb) when given",
  obtain: {
    from: "mac",
    step: "copy CallHistory.storedata from ~/Library/Application Support/CallHistoryDB/",
  },
  calls: {
    lengths: "all",
    how: "every phone and FaceTime call the call history keeps (about a year back): when, how long, which way, answered or not",
  },
  callsOnly: true,
  encrypted: null,
};
