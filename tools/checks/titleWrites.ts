// No page sets the browser tab's title as it runs: the tab says the archive's one title on every page (server/tabTitle.ts,
// which writes it into every html the archive serves), whatever page, tab or item is open. So no code file of the
// checkout's, the core's or a first-party module's, tests aside, reads or writes `document.title` or reaches the
// document's <title> element, and no component renders a <title> outside an <svg> (React hoists such a one into the
// document's head, where it is the tab's title; inside an <svg> it is the drawing's own tooltip). Comments may name them.
// titleWrites.test.ts runs this on the repository.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "../../server/dataHome.ts";
import { checkedFiles } from "./coreAlone.ts";
import { uncommented } from "./coreNames.ts";

const SCRIPT = /\.[cm]?[jt]sx?$/;
const JSX = /\.[jt]sx$/;
const TEST = /\.test\.[cm]?[jt]sx?$/;
/** `document.title`, or the document's <title> element asked for by a selector. */
const DOCUMENT_TITLE = /\bdocument\s*\.\s*title\b|\bquerySelector(?:All)?\(\s*["'`]title\b/g;
/** An <svg> opened, one closed, and a <title>, in the order they come. */
const SVG_OR_TITLE = /<svg\b|<\/svg\s*>|<title\b/g;

/** Where the string opened by the quote at `start` of `code` ends: just past its closing quote. */
function pastString(code: string, start: number): number {
  const quote = code[start];
  let at = start + 1;
  while (at < code.length && code[at] !== quote) at += code[at] === "\\" ? 2 : 1;
  return at + 1;
}

/**
 * Where the tag whose attributes start at `start` of `code` ends (just past its `>`), and whether it closes itself
 * (`/>`): a `>` counts only outside a quoted value and outside every {…} expression, however deep its braces go.
 */
function tagEnd(code: string, start: number): { end: number; selfClosing: boolean } {
  let depth = 0;
  let at = start;
  while (at < code.length) {
    const char = code[at];
    if (char === '"' || char === "'" || (char === "`" && depth > 0)) at = pastString(code, at);
    else if (char === "{") (depth += 1), (at += 1);
    else if (char === "}") (depth = Math.max(0, depth - 1)), (at += 1);
    else if (char === ">" && depth === 0) return { end: at + 1, selfClosing: code.slice(start, at).trimEnd().endsWith("/") };
    else at += 1;
  }
  return { end: code.length, selfClosing: false };
}

/** The line of `index` in `text`, from 1. */
const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

/** Where `code`, a script at `path`, sets the tab's title: each as `<line>: <what>`. */
export function titleWritesIn(code: string, path: string): string[] {
  const bare = uncommented(code);
  const found = [...bare.matchAll(DOCUMENT_TITLE)].map((match) => `${lineAt(bare, match.index)}: ${match[0].replace(/\s+/g, "")}`);
  if (JSX.test(path)) {
    let depth = 0;
    const tags = new RegExp(SVG_OR_TITLE);
    for (let match = tags.exec(bare); match; match = tags.exec(bare)) {
      if (match[0].startsWith("</")) depth = Math.max(0, depth - 1);
      else if (match[0].startsWith("<svg")) {
        const tag = tagEnd(bare, tags.lastIndex);
        tags.lastIndex = tag.end;
        if (!tag.selfClosing) depth += 1;
      } else if (depth === 0) found.push(`${lineAt(bare, match.index)}: a <title> outside an <svg>`);
    }
  }
  return found.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
}

/** Each place in the checkout at `root`, tests aside, that sets the tab's title, as `<path>:<line>: <what>`. */
export function repositoryTitleWrites(root = REPO): string[] {
  return checkedFiles(root)
    .filter((path) => SCRIPT.test(path) && !TEST.test(path) && !path.startsWith("node_modules/") && !path.includes("/node_modules/"))
    .flatMap((path) => titleWritesIn(readFileSync(join(root, path), "utf8"), path).map((where) => `${path}:${where}`));
}
