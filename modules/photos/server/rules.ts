// Which items of the library the Photos page shows, and the module's own settings. Each rule here is one of the
// captain's calls of the design report (16 November 2026), as he answered it or, where he has not yet, at its more
// private choice: an answer is a change to DEFAULTS, or a key of the settings' "photos", never to the code around it.
//
//   P2  pictures saved by chat apps and by social apps   sensitive like the rest of the library (his word of 7
//                                                        December 2026); off the page until he shows them
//                                                        (show.savedByChat, show.savedBySocial)
//   P3  screenshots                                      sensitive like the rest; off the page until he shows
//                                                        them (show.screenshots)
//   P5  colour                                           worked out from each small picture by plain arithmetic, a step
//                                                        of its own he can switch off (colour); never a model
//
// What is left out is left out whole: never loaded, no picture of it read, counted alone (LeftOut). An item is judged
// by what the library's own database says of it (which app saved it, whether Photos took it for a screenshot), never
// by its picture.

import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { moduleSettings, Schema } from "life-archive/sdk/server.ts";
import { PHOTOS, type LeftOut } from "../wire.ts";
import type { LibraryAsset } from "./library.ts";

/** What the page shows of the library beyond his own photographs. */
export interface ShowRules {
  /** P3: what Photos took for a screenshot. One may be a copy of a chat, which only reading it could tell. */
  readonly screenshots: boolean;
  /** P2: what a messaging app saved (WhatsApp, Messenger, Messages and the like), and what Messages shared with him. */
  readonly savedByChat: boolean;
  /** P2: what a social app saved (Facebook, Instagram, X and the like), which may have come through its messages. */
  readonly savedBySocial: boolean;
  /** What he hid in Photos. */
  readonly hidden: boolean;
  /** Videos, each shown by its poster frame. */
  readonly videos: boolean;
}

/** The rules until the captain answers: the more private choice of each call. */
export const DEFAULTS: ShowRules = { screenshots: false, savedByChat: false, savedBySocial: false, hidden: false, videos: true };

const Show = Schema.Struct({
  screenshots: Schema.optionalKey(Schema.Boolean),
  savedByChat: Schema.optionalKey(Schema.Boolean),
  savedBySocial: Schema.optionalKey(Schema.Boolean),
  hidden: Schema.optionalKey(Schema.Boolean),
  videos: Schema.optionalKey(Schema.Boolean),
});

/** The settings' "photos": where the library is, and any rule set otherwise (README.md's "Its settings"). */
const OwnSettings = Schema.Struct({
  library: Schema.optionalKey(Schema.String),
  show: Schema.optionalKey(Show),
  colour: Schema.optionalKey(Schema.Boolean),
});

/** Where a Mac keeps its Photos library unless told otherwise. */
export const DEFAULT_LIBRARY = join(homedir(), "Pictures", "Photos Library.photoslibrary");

export interface PhotosSettings {
  readonly library: string;
  readonly show: ShowRules;
  /** P5: whether each photo's colour is worked out (the mean of its small picture's pixels). Off, the page has no Colour and its dots are plain. */
  readonly colour: boolean;
}

/** This archive's photos settings: its library and its rules, each default standing where the settings say nothing. */
export function photosSettings(): PhotosSettings {
  const own = moduleSettings(PHOTOS, OwnSettings);
  const named = own.library ? own.library.replace(/^~(?=\/)/, homedir()) : DEFAULT_LIBRARY;
  // Whole and standardized, as the app takes it: no `.`, `..`, `//` or trailing slash.
  const library = isAbsolute(named) ? resolve(named) : named;
  return { library, show: { ...DEFAULTS, ...own.show }, colour: own.colour ?? true };
}

/** Why the app would refuse `library` (helper/main.swift's loadOrder), in words with what to do; null when it takes it. */
export function libraryProblem(library: string): string | null {
  if (!isAbsolute(library)) return "the settings' photos.library is not a whole path: give the library's folder from / (or ~/)";
  if (!library.endsWith(".photoslibrary")) return "the settings' photos.library is not a Photos library: give its folder, whose name ends in .photoslibrary";
  return null;
}

// Apps by their bundle ids, as the library records which one saved an item. Public products, named as such. An id
// counts in any case, with whatever follows it after a dot: an app's extensions ("net.whatsapp.WhatsApp.ShareExtension")
// are the app, while another app whose id merely begins the same is not. An app's other editions are named apart.
const MESSAGING = [
  "net.whatsapp.WhatsApp", "net.whatsapp.WhatsAppSMB", "com.facebook.Messenger", "com.apple.MobileSMS", "com.tencent.xin", "com.tencent.mqq", "ph.telegra.Telegraph",
  "com.hammerandchisel.discord", "org.whispersystems.signal", "com.tinyspeck.chatlyio", "jp.naver.line", "com.skype.skype", "com.viber",
  "com.kakao.KakaoTalk", "com.microsoft.skype.teams", "com.google.Dynamite", "com.apple.iChat",
].map((id) => id.toLowerCase());
const SOCIAL = [
  "com.facebook.Facebook", "com.burbn.instagram", "com.atebits.Tweetie2", "com.reddit.Reddit", "com.zhiliaoapp.musically", "com.linkedin.LinkedIn",
  "com.toyopagroup.picaboo", "com.burbn.barcelona", "xyz.blueskyweb.app", "com.pinterest", "com.tumblr.tumblr",
].map((id) => id.toLowerCase());

const savedByOneOf = (savedBy: string | null, apps: readonly string[]): boolean =>
  savedBy !== null && apps.some((app) => { const id = savedBy.toLowerCase(); return id === app || id.startsWith(`${app}.`); });

/** Why the rules leave `asset` out, or null when it is shown: the first of the calls that says so. */
export function leftOutBy(asset: LibraryAsset, rules: ShowRules): keyof Omit<LeftOut, "noThumbnail"> | null {
  if (asset.hidden && !rules.hidden) return "hidden";
  if (asset.screenshot && !rules.screenshots) return "screenshots";
  if ((asset.sharedWithYou || savedByOneOf(asset.savedBy, MESSAGING)) && !rules.savedByChat) return "savedByChat";
  if (savedByOneOf(asset.savedBy, SOCIAL) && !rules.savedBySocial) return "savedBySocial";
  if (asset.kind === "video" && !rules.videos) return "videos";
  return null;
}

/**
 * Whether `asset` is one of his own photographs, whose place the plans module and the day reconcile read for where he
 * was (places.ts, pictures.ts): not one he hid, nor a screenshot or what a chat or social app saved or shared with him,
 * whose place is not where he was.
 */
export const ownPhoto = (asset: LibraryAsset): boolean => leftOutBy(asset, { hidden: false, screenshots: false, savedByChat: false, savedBySocial: false, videos: true }) === null;

/** Nothing left out yet. */
export const nothingLeftOut = (): LeftOut => ({ screenshots: 0, savedByChat: 0, savedBySocial: 0, hidden: 0, videos: 0, noThumbnail: 0 });

/**
 * What put an item in the library when it was not his camera, in a word for its card: "AirDrop", else the app's own
 * name from its bundle id's last step ("com.adobe.PSMobile": "PSMobile"). Null for the camera, or nothing recorded.
 */
export function sourceWord(savedBy: string | null): string | null {
  if (savedBy === null || savedBy === "com.apple.camera" || savedBy === "com.apple.springboard") return null;
  if (savedBy === "com.apple.sharingd") return "AirDrop";
  const last = savedBy.split(".").at(-1) ?? savedBy;
  return last.length > 0 ? last : null;
}
