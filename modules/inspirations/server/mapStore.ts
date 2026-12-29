// The map's tables in the inspirations' database (db.ts's second migration): the only code that reads or writes them.
//
//   inspiration_description   the AI's words for each of his items: what it shows, its mood, colour, motion and feel,
//                             written from what the module keeps of it (its title, its post's words, its kept picture;
//                             never his caption, which is his reaction and embedded on its own). Its basis is a hash of
//                             those, so an item whose preview brings a picture or words later is described again. A
//                             try that fails is tried again after a growing wait, and given up on after DESCRIBE_TRIES.
//                             An item an agent took in has the agent's description instead
//                             (seen.ts's inspiration_agent_note, read here), and is not described by the AI. What the
//                             Space fetched of the post itself (inspiration_seen: its words, its transcript) is content,
//                             and the map never reads it; only its sound's name and what this Mac heard of it
//                             (inspiration_seen's sound and heard), which join its description (mapText.ts)
//   inspiration_vector        each item's vector, of either set, with the basis of the words it was made from
//                             (mapText.ts): one whose basis is not its item's now is made again
//   inspiration_map, _cluster, _point
//                             each set's latest clusters, named, and every item's place, replaced whole when made again
//
// The made-up set's items are never rows of inspiration: they live in fixtures/madeUpMap.ts, and only their vectors
// and their map are kept here, under the set `made-up`. Hidden items are left off the map.

import { createHash } from "node:crypto";
import { transaction, type Db } from "life-archive/sdk/server.ts";
import type { MapSet } from "../mapWire.ts";
import { PLACEHOLDER_TITLE, postWords, type ItemWords } from "./mapText.ts";

/** After this many failed tries an item's description is given up on, until asked for again. */
export const DESCRIBE_TRIES = 4;

/** An item of his as the map reads it: its words, and what it is. */
export interface RealItem {
  id: number;
  platform: string;
  form: string;
  link: string | null;
  author: string | null;
  words: ItemWords;
  /** Its first kept picture (his own file, else its preview's). */
  picture: { fileId: number; path: string; mime: string; sha256: string } | null;
  imageUrl: string | null;
  /** Whether its preview has settled (found, none or failed): it is described only then, so once, with its picture. */
  previewSettled: boolean;
  description: { state: "done" | "failed" | "none"; text: string | null; basis: string; model: string | null; at: number; tries: number; retryAt: number } | null;
  /**
   * The description an agent wrote of it when it took it in (seen.ts's inspiration_agent_note):
   * fuller than the AI's (it saw the post itself), so it is the item's description, and the AI writes none.
   */
  agentNote: { text: string; agent: string; at: number } | null;
}

/** An item to describe: what is known of it, and the basis its description will carry. */
export interface DescribeWork {
  id: number;
  platform: string;
  form: string;
  title: string | null;
  author: string | null;
  postText: string | null;
  /** Its kept picture, relative to the module's folder. */
  picture: { path: string; mime: string } | null;
  basis: string;
  tries: number;
}

export interface StoredVector {
  model: string;
  basis: string;
  vector: Float32Array;
}

export interface StoredMap {
  basis: string;
  model: string;
  method: string;
  k: number;
  items: number;
  namedBy: string;
  madeAt: number;
  askedAt: number | null;
  clusters: Array<{ n: number; name: string; blurb: string; centroid: Float32Array }>;
  points: Array<{ item: number; cluster: number; x: number; y: number }>;
}

/** The pictures an item is shown by, on the map and to the AI (Codex reads these). */
const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

interface RealRow {
  id: number;
  platform: string;
  form: string;
  link: string | null;
  title: string | null;
  author: string | null;
  description: string | null;
  image_url: string | null;
  preview_state: string;
  caption: string;
  tags: string;
  ai_tags: string;
  file_id: number | null;
  file_path: string | null;
  file_mime: string | null;
  file_sha: string | null;
  d_state: "done" | "failed" | "none" | null;
  d_text: string | null;
  d_basis: string | null;
  d_model: string | null;
  d_at: number | null;
  d_tries: number | null;
  d_retry: number | null;
  n_text: string | null;
  n_agent: string | null;
  n_at: number | null;
  s_name: string | null;
  s_heard: string | null;
}

const toBlob = (vector: Float32Array): Uint8Array => new Uint8Array(vector.buffer.slice(vector.byteOffset, vector.byteOffset + vector.byteLength));
const fromBlob = (blob: Uint8Array): Float32Array => new Float32Array(blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength));

/** What an item's description is written from, hashed: when it changes, it is described again. */
export function describeBasis(item: Pick<DescribeWork, "platform" | "form" | "title" | "author" | "postText"> & { pictureSha: string | null }): string {
  return createHash("sha256").update(JSON.stringify([item.platform, item.form, item.title, item.author, item.postText, item.pictureSha])).digest("hex").slice(0, 32);
}

export class InspirationMap {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  // --- his items

  /** His items on the map (hidden ones aside), with their words, picture and description, by id. */
  realItems(only?: number): RealItem[] {
    const rows = this.db
      .prepare(
        `SELECT i.id, i.platform, i.form, i.link, i.title, i.author, i.description, i.image_url, i.preview_state, i.caption,
           (SELECT json_group_array(name) FROM (SELECT t.name FROM inspiration_item_tag it JOIN inspiration_tag t ON t.id = it.tag_id
              WHERE it.inspiration_id = i.id ORDER BY t.sort_order, t.name)) AS tags,
           (SELECT json_group_array(name) FROM (SELECT name FROM inspiration_ai_tag WHERE inspiration_id = i.id ORDER BY rank)) AS ai_tags,
           f.id AS file_id, f.path AS file_path, f.mime AS file_mime, f.sha256 AS file_sha,
           d.state AS d_state, d.text AS d_text, d.basis AS d_basis, d.model AS d_model, d.at AS d_at, d.tries AS d_tries, d.retry_at AS d_retry,
           n.description AS n_text, n.agent AS n_agent, n.at AS n_at,
           s.sound AS s_name, s.heard AS s_heard
         FROM inspiration i
         LEFT JOIN inspiration_file f ON f.id = (SELECT id FROM inspiration_file WHERE inspiration_id = i.id AND mime IN (${PICTURE_TYPES.map((type) => `'${type}'`).join(", ")})
                                                 ORDER BY role = 'preview', id LIMIT 1)
         LEFT JOIN inspiration_description d ON d.inspiration_id = i.id
         LEFT JOIN inspiration_agent_note n ON n.inspiration_id = i.id
         LEFT JOIN inspiration_seen s ON s.inspiration_id = i.id
         WHERE i.hidden_at IS NULL ${only === undefined ? "" : "AND i.id = ?"} ORDER BY i.id`,
      )
      .all(...(only === undefined ? [] : [only])) as unknown as RealRow[];
    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      form: row.form,
      link: row.link,
      author: row.author,
      words: {
        caption: row.caption,
        title: row.title,
        postText: postWords(row.description),
        // An agent's description first; the AI's from what it was is kept while a new one is tried for.
        description: row.n_text?.trim() ? row.n_text : row.d_text,
        tags: JSON.parse(row.tags) as string[],
        aiTags: JSON.parse(row.ai_tags) as string[],
        sound: row.s_name || row.s_heard ? { name: row.s_name, heard: row.s_heard } : null,
      },
      picture: row.file_id !== null ? { fileId: row.file_id, path: row.file_path!, mime: row.file_mime!, sha256: row.file_sha! } : null,
      imageUrl: row.image_url,
      previewSettled: row.preview_state !== "pending",
      description: row.d_state
        ? { state: row.d_state, text: row.d_text, basis: row.d_basis!, model: row.d_model, at: row.d_at!, tries: row.d_tries!, retryAt: row.d_retry! }
        : null,
      agentNote: row.n_text?.trim() ? { text: row.n_text, agent: row.n_agent!, at: row.n_at! } : null,
    }));
  }

  /** What `item`'s description would be written from now. */
  static describeWork(item: RealItem): DescribeWork {
    const title = item.words.title && !PLACEHOLDER_TITLE.test(item.words.title) ? item.words.title : null;
    const picture = item.picture;
    const known = { platform: item.platform, form: item.form, title, author: item.author, postText: item.words.postText };
    const basis = describeBasis({ ...known, pictureSha: picture?.sha256 ?? null });
    return {
      ...known,
      id: item.id,
      picture: picture ? { path: picture.path, mime: picture.mime } : null,
      basis,
      tries: item.description?.basis === basis ? item.description.tries : 0,
    };
  }

  /** Where `item`'s description stands now: written from what it is now, waiting (never, or from what it was), given up on, or nothing to write from. */
  static describeState(item: RealItem, now: number): "done" | "waiting" | "due" | "failed" | "none" {
    if (item.agentNote) return "done";
    const work = InspirationMap.describeWork(item);
    const d = item.description;
    if (!d || d.basis !== work.basis) return "due";
    if (d.state !== "failed") return d.state;
    if (d.tries >= DESCRIBE_TRIES) return "failed";
    return d.retryAt <= now ? "due" : "waiting";
  }

  /** The next item to describe, oldest first; null when none is due. */
  nextDescription(now: number): DescribeWork | null {
    const item = this.realItems().find((one) => one.previewSettled && InspirationMap.describeState(one, now) === "due");
    return item ? InspirationMap.describeWork(item) : null;
  }

  /** Keeps the AI's description of an item, written from `basis`. */
  setDescription(id: number, basis: string, text: string, model: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO inspiration_description (inspiration_id, state, text, basis, model, at, error, tries, retry_at) VALUES (?, 'done', ?, ?, ?, ?, NULL, 0, 0)
         ON CONFLICT (inspiration_id) DO UPDATE SET state = 'done', text = excluded.text, basis = excluded.basis, model = excluded.model, at = excluded.at, error = NULL, tries = 0, retry_at = 0`,
      )
      .run(id, text.trim().slice(0, 2000), basis, model, now);
  }

  /** Nothing is known of an item to describe it from (no title, words or picture): said, so it is not asked again until something is. */
  describeNothing(id: number, basis: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO inspiration_description (inspiration_id, state, text, basis, model, at, error, tries, retry_at) VALUES (?, 'none', NULL, ?, NULL, ?, NULL, 0, 0)
         ON CONFLICT (inspiration_id) DO UPDATE SET state = 'none', text = NULL, basis = excluded.basis, model = NULL, at = excluded.at, error = NULL, tries = 0, retry_at = 0`,
      )
      .run(id, basis, now);
  }

  /**
   * The AI could not describe it: tried again after a growing wait (2, 4, 8... minutes, at most an hour), given up on
   * after DESCRIBE_TRIES. A description written before from what it was is kept until then.
   */
  describeFailed(id: number, basis: string, tries: number, error: string, now: number): void {
    const next = tries + 1;
    this.db
      .prepare(
        `INSERT INTO inspiration_description (inspiration_id, state, text, basis, model, at, error, tries, retry_at) VALUES (?, 'failed', NULL, ?, NULL, ?, ?, ?, ?)
         ON CONFLICT (inspiration_id) DO UPDATE SET state = 'failed', basis = excluded.basis, at = excluded.at, error = excluded.error, tries = excluded.tries, retry_at = excluded.retry_at`,
      )
      .run(id, basis, now, error.slice(0, 500), next, now + Math.min(60, 2 ** next) * 60_000);
  }

  /** Asks again for every description given up on; returns how many. */
  describeFailedAgain(): number {
    return Number(this.db.prepare("UPDATE inspiration_description SET tries = 0, retry_at = 0 WHERE state = 'failed'").run().changes);
  }

  // --- vectors

  /** Every vector of `set`, by item. */
  vectors(set: MapSet): Map<number, StoredVector> {
    const rows = this.db.prepare("SELECT item, model, basis, vector FROM inspiration_vector WHERE set_key = ?").all(set) as Array<{ item: number; model: string; basis: string; vector: Uint8Array }>;
    return new Map(rows.map((row) => [row.item, { model: row.model, basis: row.basis, vector: fromBlob(row.vector) }]));
  }

  /** Keeps an item's vector, made by `model` from words of `basis`. */
  putVector(set: MapSet, item: number, model: string, basis: string, vector: Float32Array, now: number): void {
    this.db
      .prepare(
        `INSERT INTO inspiration_vector (set_key, item, model, basis, vector, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (set_key, item) DO UPDATE SET model = excluded.model, basis = excluded.basis, vector = excluded.vector, at = excluded.at`,
      )
      .run(set, item, model, basis, toBlob(vector), now);
  }

  /** Lets go of the vectors of `set` whose item is not among `items` (hidden since, or a made-up item no longer in its fixture). */
  dropVectorsBut(set: MapSet, items: readonly number[]): number {
    return Number(this.db.prepare("DELETE FROM inspiration_vector WHERE set_key = ? AND item NOT IN (SELECT value FROM json_each(?))").run(set, JSON.stringify(items)).changes);
  }

  /** When `set`'s newest vector was made, or null for none. */
  newestVector(set: MapSet): number | null {
    return (this.db.prepare("SELECT max(at) AS at FROM inspiration_vector WHERE set_key = ?").get(set) as { at: number | null }).at;
  }

  // --- maps

  /** `set`'s latest map, or null before the first. */
  map(set: MapSet): StoredMap | null {
    const row = this.db.prepare("SELECT * FROM inspiration_map WHERE set_key = ?").get(set) as
      | { basis: string; model: string; method: string; k: number; items: number; named_by: string; made_at: number; asked_at: number | null }
      | undefined;
    if (!row) return null;
    const clusters = (this.db.prepare("SELECT n, name, blurb, centroid FROM inspiration_cluster WHERE set_key = ? ORDER BY n").all(set) as Array<{ n: number; name: string; blurb: string; centroid: Uint8Array }>)
      .map((c) => ({ n: c.n, name: c.name, blurb: c.blurb, centroid: fromBlob(c.centroid) }));
    const points = this.db.prepare("SELECT item, cluster, x, y FROM inspiration_point WHERE set_key = ? ORDER BY item").all(set) as StoredMap["points"];
    return { basis: row.basis, model: row.model, method: row.method, k: row.k, items: row.items, namedBy: row.named_by, madeAt: row.made_at, askedAt: row.asked_at, clusters, points };
  }

  /** Replaces `set`'s map whole. */
  saveMap(set: MapSet, map: Omit<StoredMap, "askedAt">): void {
    transaction(this.db, () => {
      this.db.prepare("DELETE FROM inspiration_map WHERE set_key = ?").run(set);
      this.db
        .prepare("INSERT INTO inspiration_map (set_key, basis, model, method, k, items, named_by, made_at, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)")
        .run(set, map.basis, map.model, map.method, map.k, map.items, map.namedBy, map.madeAt);
      const cluster = this.db.prepare("INSERT INTO inspiration_cluster (set_key, n, name, blurb, centroid) VALUES (?, ?, ?, ?, ?)");
      for (const c of map.clusters) cluster.run(set, c.n, c.name, c.blurb, toBlob(c.centroid));
      const point = this.db.prepare("INSERT INTO inspiration_point (set_key, item, cluster, x, y) VALUES (?, ?, ?, ?, ?)");
      for (const p of map.points) point.run(set, p.item, p.cluster, p.x, p.y);
    });
  }

  /** Asks for `set`'s map to be made again at the server's next look; false when there is none yet (one is on its way anyway). */
  askMap(set: MapSet, now: number): boolean {
    return Number(this.db.prepare("UPDATE inspiration_map SET asked_at = ? WHERE set_key = ?").run(now, set).changes) > 0;
  }
}
