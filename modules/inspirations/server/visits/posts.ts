// Reading a post on YouTube or TikTok from the host's semantic snapshot alone (page.ts's outline, never the DOM): its
// author, its own words, what its media is. Pure, so tests read made-up outlines. Each reader keeps the post and nothing
// around it: no replies, no recommendations, no one else's words. (An X post is read through FxTwitter: ../xPosts.ts.)
//
//   YouTube  a watch page (a Short opens as one too): its title from the page's title, its channel from the Subscribe
//            button ("Subscribe to <channel>."), else the channel's link beside its avatar
//   TikTok   a post's page: its author's display name (the link before the post's date, "· 2019-7-27") and handle (a link
//            beside an image of the same name), its words between the date and its sound, and its sound from the link
//            "Watch more videos with music <sound>"

import { type OutlineNode, type PageReading, words } from "./page.ts";

const isLink = (node: OutlineNode, name?: RegExp) => node.role === "link" && node.name !== null && (!name || name.test(node.name));
/** The author as kept: "Name (@handle)", or whichever of the two is known. */
const authorOf = (name: string | null, handle: string | null): string | null =>
  name && handle ? `${name} (${handle})` : (name ?? handle);

/** A YouTube watch page (see the top): a video, always; its title its words. */
export function readYouTube(nodes: readonly OutlineNode[], title: string | null): PageReading {
  const subscribe = nodes.map((node) => (node.role === "button" ? /^Subscribe to (.+)\.$/.exec(node.name ?? "")?.[1] : undefined)).find(Boolean) ?? null;
  const beside = nodes.find((node, i) => isLink(node) && nodes.slice(i + 1, i + 4).some((next) => next.role === "image" && next.name === node.name))?.name ?? null;
  const heading = title?.replace(/\s+-\s+YouTube$/, "").trim() || null;
  return { kind: "video", author: subscribe ?? beside, text: heading === "YouTube" ? null : heading, alt: [], sound: null };
}

const TIKTOK_DATE = /^·\s/;
const TIKTOK_SOUND = /^Watch more videos with music (.+)$/;

/** A TikTok post (see the top): a video when its player shows (its progress slider, a `video` node), else a picture. */
export function readTikTok(nodes: readonly OutlineNode[]): PageReading {
  const date = nodes.findIndex((node) => node.role === "statictext" && TIKTOK_DATE.test(node.name ?? ""));
  const name = date < 0 ? null : (nodes.slice(0, date).findLast((node) => isLink(node))?.name ?? null);
  const handleNode = nodes.find((node, i) => isLink(node, /^[\w.]{2,24}$/) && nodes.slice(i + 1, i + 5).some((next) => next.role === "image" && next.name === node.name));
  const handle = handleNode ? `@${handleNode.name}` : null;
  const soundAt = nodes.findIndex((node) => isLink(node, TIKTOK_SOUND));
  const sound = soundAt < 0 ? null : TIKTOK_SOUND.exec(nodes[soundAt]!.name!)![1]!;
  let text: string | null = null;
  if (date >= 0) {
    const after = nodes.slice(date + 1, soundAt > date ? soundAt : undefined);
    const end = after.findIndex((node) => node.role === "button" && /^(more|less)$/.test(node.name ?? ""));
    text = words((end < 0 ? after : after.slice(0, end)).filter((node) => node.role === "statictext" || node.role === "linebreak"));
  }
  const video = nodes.some((node) => node.role === "video" || (node.role === "slider" && node.name === "Video progress"));
  return { kind: video ? "video" : "picture", author: authorOf(name, handle), text, alt: [], sound };
}
