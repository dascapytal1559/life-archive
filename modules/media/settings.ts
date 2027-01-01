// The media module's own settings, settings.json's `media` (docs/settings.md's "A module's own settings"; the README
// lists them):
//
//   audiobookshelf   the owner's Audiobookshelf: `server`, the address its web page opens at, with its path
//                    (https://<his server>:13378/audiobookshelf), and `user`, his user on it. The audiobookshelf
//                    connector reads that user's listening from it, and the Books and Listening tables' Listen links
//                    open there. Left out, neither. `npm run module -- media audiobookshelf <server> <user>` writes it.
//                    Its API key is never here: AUDIOBOOKSHELF_API_KEY, in .env.local.

import { moduleSettings, Schema, type Settings } from "life-archive/sdk/server.ts";

const AudiobookshelfSchema = Schema.Struct({
  server: Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s?#]+[^\s?#/]$/)),
  user: Schema.NonEmptyString,
});

/** settings.json's `media`: every key optional. */
export const MediaSettingsSchema = Schema.Struct({ audiobookshelf: Schema.optionalKey(AudiobookshelfSchema) });

/** The owner's Audiobookshelf, as settings.json names it. */
export type AudiobookshelfSettings = typeof AudiobookshelfSchema.Type;

/** The media module's section of the settings `from` (this process's, unless given). */
export const mediaSettings = (from?: Settings): typeof MediaSettingsSchema.Type => moduleSettings("media", MediaSettingsSchema, from);

/** The path Audiobookshelf serves itself under unless its owner says another (its ROUTER_BASE_PATH). */
const USUAL_PATH = "/audiobookshelf";

/** An Audiobookshelf address as the settings keep it: with no slash at its end, and its usual path when none is given; null for no address. */
export function audiobookshelfAddress(given: string): string | null {
  if (!/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(given)) return null;
  const bare = given.replace(/\/+$/, "");
  return new URL(bare).pathname === "/" ? `${bare}${USUAL_PATH}` : bare;
}
