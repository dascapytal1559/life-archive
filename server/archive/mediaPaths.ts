// Where the platforms' exports are kept, relative to the data folder: platform-exports/, every platform's exports
// unpacked as they came (<platform>/<export date>/), and media with no export behind them for a module with no store of
// its own (<platform>/live/, the copies connectors/media.ts keeps). The host hands it to a connector as `--media` unless
// its module keeps its media elsewhere (sdk/server.ts's `mediaFolder`: friend map's warehouse, modules/friend-map/mediaStore.ts).

/** The folder of every platform's exports and live media, relative to the data folder. */
export const EXPORTS_FOLDER = "platform-exports";
