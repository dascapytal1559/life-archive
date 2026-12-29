// The SDK a module's connector imports (sdk.test.ts holds every module to the SDK's files): the connector contract
// (server/connectors/contract.ts: what a connector is, the envelope of the events it writes and the commands it
// answers, how it says what went wrong; its module's own kinds of event and commands are its module's, typed and
// checked there) and the child-process edge its main.ts runs (server/connectors/runtime.ts), so a module's connector is
// written as the core's own are, and the core's host runs it the same way (server/connectors/host.ts). A module's
// module.ts names each of them, with the file the host runs (sdk/server.ts's ModuleConnectors).

export { runConnector } from "../server/connectors/runtime.ts";
export {
  connectorError, ConnectorError, whole,
  type CommandChecks, type CommandOutcome, type Connector, type ConnectorCommand, type ConnectorEvent, type ConnectorManifest, type Emit,
  type HistoryOptions, type SyncOptions,
} from "../server/connectors/contract.ts";

// What a connector that reads files and media is written with (friend map's twelve are): where exports are kept, the
// phone country a local number is read in, and the files and media an import reads.
export { EXPORTS_FOLDER } from "../server/archive/mediaPaths.ts";
export { phoneCountry } from "../server/phoneCountry.ts";
export { expandHome, jsonLines } from "../server/connectors/lines.ts";
export { type InPlaceMedia, keepByHash, type KeepMedia, MediaLedger, type MediaType, keepInPlace, mediaTypeOf, type StoredMedia, unpackFirst } from "../server/connectors/media.ts";
export { type ZipEntry, ZipFile } from "../server/connectors/zip.ts";
export { REPO, archiveFolder, jobNode, jobPath } from "../server/dataHome.ts";
export { runPromise } from "../server/effectRuntime.ts";
export { installLaunchAgent, launchdPlist, takeLock } from "../server/jobs.ts";
export { dayKey } from "../src/time.ts";
