// A stand-in for the module's Mac app (helper/main.swift) in the tests of a load: it speaks to the server as the app
// does, on the ticket it is launched with, and reads the made-up library (library.ts here) as the app reads a real one:
// it copies the library's database into the folder the order names, and hands over each small picture the server asks
// for, made no bigger than the order's edge, as PhotoKit would. No real library or picture is ever near it.

import { copyFile, lstat, readdir } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import sharp from "sharp";
import { deliverPath } from "../wire.ts";
import type { HelperOrder } from "../server/tickets.ts";
import { thumbnailFile } from "./library.ts";

export interface StandInOptions {
  /** What Photos says of the app: allowed; refused; or allowed once macOS has asked its owner, which the app says first. */
  readonly photos?: "allowed" | "refused" | "asked";
  /** Once it has said macOS is asking (with `photos: "asked"`), before it goes on: a test's hook. */
  readonly afterAsking?: () => Promise<void>;
  /** Before each batch is read, with the photos asked for: a test's hook (to hold the app, or look at the page meanwhile). */
  readonly beforeBatch?: (ids: readonly string[]) => Promise<void>;
  /** Which photos it hands over bytes for that are no picture at all, as PhotoKit is asked them: a test's hook. */
  readonly unreadable?: (id: string) => boolean;
}

export interface StandIn {
  /** Launches it with `ticket`, as macOS's launcher does: at once, the work going on after. */
  readonly launch: (ticket: string) => Promise<void>;
  /** Every batch of photos it was asked for, as PhotoKit names them. */
  readonly asked: string[][];
  /** Its runs so far, settled as each ends (with its last answer's status, or why it broke). */
  readonly runs: Promise<string>[];
}

function post(url: string, body: Buffer = Buffer.alloc(0)): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: "POST", headers: { "content-type": "application/octet-stream", "content-length": body.length } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        let json: Record<string, unknown> = {};
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>; } catch { /* its status says */ }
        resolve({ status: res.statusCode ?? 0, json });
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** Whether `folder` is what the app accepts for the copy of the database: a folder (not a link) of this user's alone (no group or other access) and empty. */
async function isEmptyOwnFolder(folder: string): Promise<boolean> {
  try {
    const info = await lstat(folder);
    return info.isDirectory() && info.uid === process.getuid?.() && (info.mode & 0o077) === 0 && (await readdir(folder)).length === 0;
  } catch {
    return false;
  }
}

/** A stand-in for the app over the made-up `library`, speaking to the server at `server()` (http://127.0.0.1:<port>). */
export function standInHelper(server: () => string, library: string, options: StandInOptions = {}): StandIn {
  const asked: string[][] = [], runs: Promise<string>[] = [];
  const run = async (ticket: string): Promise<string> => {
    const at = (tail = "") => `${server()}${deliverPath()}/${ticket}${tail}`;
    const claim = await post(at("/claim"));
    if (claim.status !== 200) return `claim ${claim.status}`;
    const order = claim.json as unknown as HelperOrder;
    if (order.task !== "load") return "not a load";
    // As the app does (helper/main.swift's loadOrder): a folder that is not its owner's alone, a link, or not empty ends it, having claimed its order and done nothing more.
    if (!(await isEmptyOwnFolder(order.into))) return "refused 65";
    if (options.photos === "refused") return `refused ${(await post(at(`?error=${encodeURIComponent("Photos is refused for Life Archive Photos")}`))).status}`;
    if (options.photos === "asked") { await post(at("/asking")); await options.afterAsking?.(); }
    const db = join(library, "database", "Photos.sqlite");
    await copyFile(db, join(order.into, "Photos.sqlite"));
    for (const side of ["-wal", "-shm"]) await copyFile(db + side, join(order.into, `Photos.sqlite${side}`)).catch(() => {});
    let answer = await post(at("/next"));
    while (answer.status === 200 && Array.isArray(answer.json.read)) {
      const ids = answer.json.read as string[];
      asked.push(ids);
      await options.beforeBatch?.(ids);
      const parts: Buffer[] = [];
      for (const id of ids) {
        const picture = options.unreadable?.(id) ? Buffer.from("no picture at all") : await sharp(thumbnailFile(library, id.split("/")[0]!)).resize(order.edge, order.edge, { fit: "inside" }).jpeg().toBuffer().catch(() => Buffer.alloc(0));
        const length = Buffer.alloc(4);
        length.writeUInt32BE(picture.length);
        parts.push(length, picture);
      }
      answer = await post(at("/next"), Buffer.concat(parts));
    }
    return answer.json.done === true ? "done" : `ended ${answer.status}`;
  };
  return {
    asked,
    runs,
    launch: async (ticket) => { runs.push(run(ticket).catch((error: Error) => `broke: ${error.message}`)); },
  };
}
