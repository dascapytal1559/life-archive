// Reading a page the host's browser shows, from its semantic snapshot alone (the driver's `semantic_v2` outline: the
// page's accessibility tree, which shows a password box's value masked), never its DOM: what a fetch keeps of it
// (fetch.ts). Pure, so tests read made-up outlines.
//
// An Instagram post is opened as its embed (`/p/<code>/embed/captioned/`): the post alone, its author, its media and
// its own words, with no sign-in wall, no feed and no one's comments; its media is a video (a `video` node), several
// pictures (a Next button) or one picture; a video whose embed will not play it (licensed music) shows only "Watch on
// Instagram", and is a video too. Another page keeps its title and the first of its visible words.

/** One node of a semantic outline: how deep, its role, its name. */
export interface OutlineNode {
  readonly depth: number;
  readonly role: string;
  readonly name: string | null;
}

/** What a fetch read of a page. */
export interface PageReading {
  readonly kind: "picture" | "pictures" | "video" | "page";
  readonly author: string | null;
  /** The post's own words (an Instagram caption, its hashtags and mentions with it), or a page's title and first words. */
  readonly text: string | null;
  /** The pictures' own descriptions the page gives (Instagram's "Photo by ... May be an image of ..."), for the agent. */
  readonly alt: readonly string[];
  /** Its sound as the page names it under the author: "Original audio", or a song's artists and title. */
  readonly sound: string | null;
}

const LINE = /^(\s*)- (\S+)(?: "((?:[^"\\]|\\.)*)")?/;

/** The nodes of a semantic outline, in order. */
export function outlineNodes(outline: string): OutlineNode[] {
  const nodes: OutlineNode[] = [];
  for (const line of outline.split("\n")) {
    const match = LINE.exec(line);
    if (!match) continue;
    let name: string | null = null;
    if (match[3] !== undefined) {
      try {
        name = JSON.parse(`"${match[3]}"`) as string;
      } catch {
        name = match[3];
      }
    }
    nodes.push({ depth: match[1]!.length, role: match[2]!, name });
  }
  return nodes;
}

/** The address of an Instagram post's embed, from its canonical link (https://www.instagram.com/p/<code>/); null for another link. */
export function instagramEmbed(link: string): string | null {
  const match = /^https:\/\/www\.instagram\.com\/p\/([A-Za-z0-9_-]+)\/$/.exec(link);
  return match ? `https://www.instagram.com/p/${match[1]}/embed/captioned/` : null;
}

/** Where a caption ends: the embed's link to its comments, its comment box, or its footer. */
const CAPTION_END = (node: OutlineNode) => node.role === "link" && node.name !== null && (/^View all [\d,]+ comments?$/.test(node.name) || node.name === "Add a comment..." || node.name === "Instagram");

/** A profile's counts as an embed's header shows them: "135K followers", "1,204 posts · 3.2M followers", "12 following". */
const PROFILE_COUNT = /^[\d.,]+\s*[KMB]?\s+(followers?|following|posts?)(\s*·\s*[\d.,]+\s*[KMB]?\s+(followers?|following|posts?))*$/i;

/** Joins a run of nodes' words as the page shows them: a linebreak a new line, the rest one space apart. */
export function words(nodes: readonly OutlineNode[]): string | null {
  const text = nodes
    .map((node) => (node.role === "linebreak" ? "\n" : (node.name ?? "")))
    .join(" ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || null;
}

/** Whether node `i` of `nodes` sits inside a link (a location's, a profile's). */
function underLink(nodes: readonly OutlineNode[], i: number): boolean {
  let depth = nodes[i]!.depth;
  for (let j = i - 1; j >= 0 && depth > 0; j--) {
    if (nodes[j]!.depth >= depth) continue;
    if (nodes[j]!.role === "link") return true;
    depth = nodes[j]!.depth;
  }
  return false;
}

/** An Instagram embed's post: its author, what its media is, its caption and its pictures' descriptions. */
export function readInstagramEmbed(nodes: readonly OutlineNode[]): PageReading {
  const author = nodes.find((node) => node.role === "link" && node.name && node.name !== "View profile")?.name ?? null;
  const video = nodes.some((node) => node.role === "video" || (node.name !== null && /(^|\s)Watch on Instagram$/.test(node.name)));
  const kind = video ? "video" : nodes.some((node) => node.role === "button" && node.name === "Next") ? "pictures" : "picture";
  // Its sound: the line under the author's name, before the View profile button. A picture post with no sound shows
  // the author's profile counts there instead ("135K followers", its words sometimes split), and may show a location as
  // a link, neither ever a sound.
  const header = nodes.slice(0, Math.max(0, nodes.findIndex((node) => node.role === "link" && node.name === "View profile")));
  const said = header.filter((node, i) => node.role === "statictext" && node.name && node.name !== author && !underLink(header, i)).map((node) => node.name!);
  const counts = said.findIndex((_, k) => PROFILE_COUNT.test(said.slice(k).join(" ")));
  const sound = (counts < 0 ? said : said.slice(0, counts)).filter((name) => !PROFILE_COUNT.test(name)).at(-1) ?? null;
  // The caption follows the post's buttons (Like, Comment, Share, Save), its likes when shown, and its author's name.
  const save = nodes.findIndex((node) => node.role === "link" && node.name === "Save");
  const byAuthor = save < 0 ? -1 : nodes.findIndex((node, i) => i > save && node.role === "link" && node.name === author);
  let text: string | null = null;
  if (byAuthor >= 0) {
    const rest = nodes.slice(byAuthor + 1);
    const end = rest.findIndex(CAPTION_END);
    text = words((end < 0 ? rest : rest.slice(0, end)).filter((node) => ["statictext", "link", "linebreak"].includes(node.role)));
  }
  const alt = [...new Set(nodes.filter((node) => node.role === "image" && node.name && node.name !== author && node.name.length > 20).map((node) => node.name!))];
  return { kind, author, text, alt, sound };
}

/** The first words of any other page: its title, then its visible text, up to `limit` characters. */
export function readPage(nodes: readonly OutlineNode[], title: string | null, limit = 2000): PageReading {
  const body = words(nodes.filter((node) => node.role === "statictext" || node.role === "heading"));
  const text = [title, body].filter(Boolean).join("\n\n");
  return { kind: nodes.some((node) => node.role === "video") ? "video" : "page", author: null, text: text ? text.slice(0, limit) : null, alt: [], sound: null };
}
