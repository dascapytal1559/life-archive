// The tickets the module's Mac app works on (helper.ts), held in the server's memory and nowhere else. A ticket is the
// server's own order, made for one launch: the app is given the ticket alone, claims it from this server (which says
// what the order is, once), and hands back on it what the order asked for. A program that launches the app itself has
// no ticket the server made, so the app does nothing for it.
//
// Two kinds of order:
//
// - one answer: a photo at full size, or the app's test. The app hands the picture over in one POST (`deliver`), or says
//   why there is none, and the ticket is done.
// - a load (loader.ts): a conversation. The app says macOS is asking its owner about Photos (`asking`), then hands over
//   step after step (`next`: first that it has put the copy of the library's database in the folder the order names,
//   then each batch of small pictures the server asked for), and the server answers each step with what to read next,
//   or that the load is done. Each step goes into the load's queue, which the load takes from and answers.

import { randomBytes } from "node:crypto";
import { Deferred, Effect, Exit, Queue } from "effect";

/** What the server orders its Mac app to do on a ticket (helper/main.swift reads it from the ticket's claim). */
export type HelperOrder =
  | { readonly task: "fetch"; readonly photo: string; readonly edge: number }
  | { readonly task: "test" }
  | LoadOrder;

/** A load: the Photos library to read, the folder (this server's, only its owner may open it) for the copy of its database, and how big a small picture is read. */
export interface LoadOrder {
  readonly task: "load";
  readonly library: string;
  readonly into: string;
  readonly edge: number;
}

/** What the app handed back on a ticket of one answer: the picture, and whether Photos lets it in, as it said. */
export interface Delivered {
  readonly bytes: Buffer;
  readonly permission: string | null;
}

/** What the server answers a step of a load: an HTTP status and its JSON. */
export interface StepAnswer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

/** A step of a load, as the app said it, and where its answer goes. "error" is the app saying why it stopped (its body). */
export interface LoadStep {
  readonly name: "asking" | "next" | "error";
  readonly body: Buffer;
  readonly reply: Deferred.Deferred<StepAnswer>;
}

/** How long the app has to claim its ticket after its launch. */
export const CLAIM_WAIT_MS = 20_000;

/** How long a photo at full size is waited for: Photos may be fetching it from iCloud. */
export const FULL_WAIT_MS = 90_000;

type Waiting =
  | { readonly kind: "answer"; readonly order: HelperOrder; claimed: boolean; readonly resolve: (delivered: Delivered) => void; readonly reject: (why: Error) => void }
  | { readonly kind: "load"; readonly order: LoadOrder; claimed: boolean; readonly steps: Queue.Queue<LoadStep> };

export class Tickets {
  private readonly waiting = new Map<string, Waiting>();

  /**
   * A ticket for `order`, and the promise of what comes back on it: settled when the app delivers on the ticket, or
   * says why it cannot, or when it has not claimed the ticket within `claimMs`, or nothing came within `waitMs`.
   */
  expect(order: Exclude<HelperOrder, LoadOrder>, waitMs = FULL_WAIT_MS, claimMs = CLAIM_WAIT_MS): { ticket: string; arrives: Promise<Delivered> } {
    const ticket = randomBytes(24).toString("hex");
    const arrives = new Promise<Delivered>((resolve, reject) => {
      const give = (why: string) => () => { done(); if (this.waiting.delete(ticket)) reject(new Error(why)); };
      const timer = setTimeout(give(`Photos did not hand the photo over within ${Math.round(waitMs / 1000)} s`), waitMs);
      const unclaimed = setTimeout(() => { if (!this.waiting.get(ticket)?.claimed) give(`the app that fetches a photo at full size did not ask for its order within ${Math.round(claimMs / 1000)} s: rebuild it with \`npm run module -- photos helper\``)(); }, claimMs);
      const done = () => { clearTimeout(timer); clearTimeout(unclaimed); };
      this.waiting.set(ticket, {
        kind: "answer",
        order,
        claimed: false,
        resolve: (delivered) => { done(); resolve(delivered); },
        reject: (why) => { done(); reject(why); },
      });
    });
    return { ticket, arrives };
  }

  /** A ticket for a load: each step the app hands over on it goes into `steps`, for the load to take and answer. */
  open(order: LoadOrder, steps: Queue.Queue<LoadStep>): string {
    const ticket = randomBytes(24).toString("hex");
    this.waiting.set(ticket, { kind: "load", order, claimed: false, steps });
    return ticket;
  }

  /** Whether the app has claimed `ticket`. */
  claimed(ticket: string): boolean {
    return this.waiting.get(ticket)?.claimed === true;
  }

  /** The order on `ticket`, for the app's claim: once, and only for a ticket this server made and still waits on. */
  claim(ticket: string): HelperOrder | null {
    const waiting = this.waiting.get(ticket);
    if (!waiting || waiting.claimed) return null;
    waiting.claimed = true;
    return waiting.order;
  }

  /** Whether `ticket` is a load's, claimed and still open. */
  isLoad(ticket: string): boolean {
    const waiting = this.waiting.get(ticket);
    return waiting?.kind === "load" && waiting.claimed;
  }

  /**
   * Hands a step of a load to the load on `ticket`, and its answer back: null when no claimed load waits on that ticket
   * (it ended, or the server never made it).
   */
  step(ticket: string, name: LoadStep["name"], body: Buffer): Effect.Effect<StepAnswer | null> {
    return Effect.suspend(() => {
      const waiting = this.waiting.get(ticket);
      if (waiting?.kind !== "load" || !waiting.claimed) return Effect.succeed(null);
      const reply = Deferred.makeUnsafe<StepAnswer>();
      if (!Queue.offerUnsafe(waiting.steps, { name, body, reply })) return Effect.succeed(null);
      return Deferred.await(reply);
    });
  }

  /** Settles a claimed `ticket` of one answer with what the app delivered, or with why there is nothing. Whether a claimed ticket waited on it. */
  deliver(ticket: string, outcome: Delivered | Error): boolean {
    const waiting = this.waiting.get(ticket);
    if (waiting?.kind !== "answer" || !waiting.claimed) return false;
    this.waiting.delete(ticket);
    if (outcome instanceof Error) waiting.reject(outcome); else waiting.resolve(outcome);
    return true;
  }

  /** Lets go of a ticket of one answer unsettled by the app, with why (its launch failed). */
  cancel(ticket: string, why: Error): void {
    const waiting = this.waiting.get(ticket);
    if (waiting?.kind !== "answer") return;
    this.waiting.delete(ticket);
    waiting.reject(why);
  }

  /**
   * Ends a load's `ticket`: nothing more is taken on it, and a step handed over that the load never took is answered
   * that the load has ended, so the app stops.
   */
  close(ticket: string): void {
    const waiting = this.waiting.get(ticket);
    if (waiting?.kind !== "load") return;
    this.waiting.delete(ticket);
    for (let left = Queue.takeUnsafe(waiting.steps); left !== undefined && Exit.isSuccess(left); left = Queue.takeUnsafe(waiting.steps)) {
      Deferred.doneUnsafe(left.value.reply, Effect.succeed({ status: 409, body: { error: "the load has ended" } }));
    }
    Queue.shutdownUnsafe(waiting.steps);
  }
}
