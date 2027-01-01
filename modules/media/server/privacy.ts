// The media module's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's server/privacy/policy.ts,
// and docs/privacy.md is them all): all of it open to public. His notes on films and books are his own writing, held back from
// anything public and in no commit; what he watched and read, when and how he rated it are open, shown on the Events
// pages as titles are.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const MEDIA_PRIVACY: ModulePrivacy = {
  heldBack: [
    "his notes on the films he watched and the books he read (the media module: `modules/media/media.sqlite`'s `film_watch.note` and `book_read.note` of his own entries, and the words he asked an agent with, `why`): read on his pages only by the entry's drawer on the Events pages when he asks (`Show the note`, each read kept in the trail), by every key at the agents' door with the entry (`media_list`), and put into the Letterboxd import file only when he asks for it (`--with-notes`, or `?notes=1`, also kept in the trail), since Letterboxd shows a review to anyone",
  ],
  guards: [
    "a Letterboxd or Audible copy keeps how long its review is, never its words; the calendar's rows say whether an entry has a note, never the note",
    "the lookups ask TMDB (with the archive's own read access token or key, from the environment, never logged or answered), Wikidata, Wikipedia, Open Library and Audible's public catalog for a title (and year or author) alone, with nothing of his; posters and covers are downloaded once into `modules/media/art/` and served by the archive's own server, so viewing the tables tells no other site what he watched or read",
    "Letterboxd is read from his public profile's feed and his own export, and written only by the import file he uploads himself: nothing signs in to Letterboxd, Audible or Amazon for him, and no audible-cli",
    "Jellyfin is read, never written, through its API with an API key of the archive's own (JELLYFIN_API_KEY, from the environment or .env.local, never in a settings file, logged or answered), for his Jellyfin user's plays alone: another user's plays are counted and left, never kept",
    "Audiobookshelf is read, never written, through its API and its socket with an API key of the archive's own (AUDIOBOOKSHELF_API_KEY, from the environment or .env.local, never in a settings file, an address, logged or answered), for his Audiobookshelf user alone; the server's address is in the archive's settings (`settings.json`'s `media`) and in the Listen links his own pages draw, never on the calendar's rows",
  ],
  open: [
    "the media module's diary but its notes: each film he watched (its title, year and ids, the day, his rating, rewatch and like) and each book he read or listened to (title, authors, format, the audiobook's ASIN, the days begun and finished, minutes listened, rating), each copy Letterboxd's diary, Jellyfin's plays (with the time each viewing began) and Audible's export keep of them, and Audiobookshelf's record of his listening (when each book was begun and finished, and each sitting: when it began and how many minutes), the audiobooks his Audiobookshelf server holds (title, authors, ASIN, length), and the catalogue of films, books and audiobook editions looked up (directors, authors, narrators, lengths, ids, and the posters and covers kept in `modules/media/art/`)",
  ],
};
