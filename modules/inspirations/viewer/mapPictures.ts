// The Map tab's pictures, as the canvas draws them (mapScene.ts): the atlas pages of small tiles for the middle zoom
// (each a few hundred items in one request), and each item's close-up thumbnail, asked for only while it is on the
// view and close enough to need it, the nearest the view's middle first, a few at a time. The close-ups kept are
// capped, the least lately drawn let go first, never one the last frame drew or one come since (so a view with more
// close-ups on it than the cap keeps them all, rather than asking again for each one let go). Both come from the map's routes (server/mapHttp.ts), as WebP the
// browser keeps (their addresses carry their versions).

import { atlasUrl, type MapAtlas, type MapSet, thumbUrl } from "../mapWire.ts";

/** The most close-ups kept at once (each about 400 kB decoded), and asked for at once. */
const CLOSE_KEPT = 300;
const ASKING = 6;

type Loading = "loading" | "failed";

export class MapPictures {
  private readonly pages: Array<ImageBitmap | Loading | undefined> = [];
  private readonly close = new Map<number, ImageBitmap>();
  private readonly closeState = new Map<number, Loading>();
  private wanted: Array<{ item: number; version: string }> = [];
  /** The close-ups drawn in the frame being drawn; and those the last one drew (want ends a frame), with those come since, which it wanted. */
  private drawing = new Set<number>();
  private onView = new Set<number>();
  private asking = 0;
  private gone = false;

  /**
   * The pictures of `set`'s map, in the pages `atlas` names. `changed` is called when a picture arrives (to draw
   * again), `stale` when an atlas page has changed on the server since the map was read (to read it again).
   */
  private readonly set: MapSet;
  private readonly atlas: MapAtlas | null;
  private readonly changed: () => void;
  private readonly stale: () => void;

  constructor(set: MapSet, atlas: MapAtlas | null, changed: () => void, stale: () => void) {
    this.set = set;
    this.atlas = atlas;
    this.changed = changed;
    this.stale = stale;
  }

  /** Atlas page `page`, when it has come; asked for the first time it is wanted. */
  page(page: number): ImageBitmap | null {
    const had = this.pages[page];
    if (had instanceof ImageBitmap) return had;
    if (had === undefined && this.atlas && page < this.atlas.pages.length) {
      this.pages[page] = "loading";
      void this.load(atlasUrl(this.set, page, this.atlas.pages[page]!)).then(
        (bitmap) => {
          if (this.gone) return bitmap.close();
          this.pages[page] = bitmap;
          this.changed();
        },
        (status: unknown) => {
          this.pages[page] = "failed";
          if (status === 404 && !this.gone) this.stale();
        },
      );
    }
    return null;
  }

  /** Item `item`'s close-up, when it has come (it counts as drawn now). */
  closeUp(item: number): ImageBitmap | null {
    const bitmap = this.close.get(item);
    if (!bitmap) return null;
    this.close.delete(item);
    this.close.set(item, bitmap);
    this.drawing.add(item);
    return bitmap;
  }

  /**
   * The close-ups the view needs now, the most wanted first, as a frame ends: these are asked for next, any wanted
   * before and not yet asked for are not.
   */
  want(items: Array<{ item: number; version: string }>): void {
    this.onView = this.drawing;
    this.drawing = new Set();
    this.wanted = items.filter((one) => !this.close.has(one.item) && !this.closeState.has(one.item));
    this.ask();
  }

  private ask(): void {
    while (!this.gone && this.asking < ASKING && this.wanted.length > 0) {
      const { item, version } = this.wanted.shift()!;
      if (this.close.has(item) || this.closeState.has(item)) continue;
      this.closeState.set(item, "loading");
      this.asking++;
      void this.load(thumbUrl(this.set, item, version))
        .then(
          (bitmap) => {
            if (this.gone) return bitmap.close();
            this.closeState.delete(item);
            this.close.set(item, bitmap);
            this.onView.add(item);
            for (const [old, oldBitmap] of this.close) {
              if (this.close.size <= CLOSE_KEPT) break;
              if (this.onView.has(old)) continue;
              oldBitmap.close();
              this.close.delete(old);
            }
            this.changed();
          },
          () => this.closeState.set(item, "failed"),
        )
        .finally(() => {
          this.asking--;
          this.ask();
        });
    }
  }

  private async load(url: string): Promise<ImageBitmap> {
    const res = await fetch(url);
    if (!res.ok) throw res.status;
    return createImageBitmap(await res.blob());
  }

  /** Lets every picture go; nothing more is asked for. */
  dispose(): void {
    this.gone = true;
    for (const page of this.pages) if (page instanceof ImageBitmap) page.close();
    for (const bitmap of this.close.values()) bitmap.close();
    this.close.clear();
    this.wanted = [];
  }
}
