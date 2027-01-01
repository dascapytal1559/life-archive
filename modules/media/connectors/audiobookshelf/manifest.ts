import type { ConnectorManifest } from "life-archive/sdk/connector.ts";

export const manifest: ConnectorManifest = {
  id: "audiobookshelf",
  label: "Audiobookshelf listening, as it happens",
  platform: "audiobookshelf",
  // Audiobookshelf says over its socket when the owner listens; an hourly read is the backup (read.ts).
  cadence: { as: "messages-come" },
  sourceKind: "live",
  capabilities: { history: true, sync: true, send: false },
  needs: [],
  // No usual place: the server and the user are the media module's own settings, which `npm run module -- media
  // audiobookshelf` names (../../settings.ts).
  description:
    "The audiobooks the captain listened to on his Audiobookshelf server, through its API with an API key of the archive's own " +
    "(AUDIOBOOKSHELF_API_KEY, in .env.local), for his Audiobookshelf user alone: each book listened to a book-read copy for the media module " +
    "(its title, authors and ASIN, the day begun, when it was finished, the minutes listened), each listen of a minute or more a book-sitting " +
    "at the time it began, and which books the server holds, for the Books table's Listen links; read as Audiobookshelf says he listened, over " +
    "one held connection, at each connect, and every hour for a listen synced late that it says nothing of, once set up (npm run module -- media " +
    "audiobookshelf <server> <user>)",
};
