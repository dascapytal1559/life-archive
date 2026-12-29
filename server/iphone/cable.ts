// Which phones are on this Mac's cable, kept from usbmuxd as they come and go (usbmux.ts's `comings`) for as long as a
// scope lasts: the cable trigger (onCable.ts) waits on it for a phone just plugged in, which launchd's USB event can
// come half a second before usbmuxd lists, and sees by it a phone unplugged, or unplugged and plugged in again, while
// its commands run.

import { Effect, Schedule, type Scope, Stream, SubscriptionRef } from "effect";
import { type Coming, comings, type UsbmuxUnreadable } from "./usbmux.ts";

/** A UDID as one form whichever tool wrote it: usbmuxd's serial may carry a suffix after ':' and may lack the dash devicectl writes in a 24-character UDID (libimobiledevice's client mends both), and either may differ in case. */
export const sameUdid = (udid: string): string => udid.split(":")[0]!.replaceAll("-", "").toUpperCase();

/** The phones on the cable now: each one's UDID (sameUdid's form) with the number of its plug-in, which differs each time it is plugged in. */
export type OnCable = ReadonlyMap<string, number>;

export interface Cable {
  /** The phones on the cable this moment. */
  readonly now: Effect.Effect<OnCable>;
  /** Waits until the phones on the cable are as `test` says (at once when they are), and gives them. */
  readonly until: (test: (phones: OnCable) => boolean) => Effect.Effect<OnCable>;
}

/** Between losing usbmuxd (it restarted) and listening to it again. */
const AGAIN_MS = 1_000;

/** The cable, listened to until the scope closes. A lost usbmuxd takes every phone off it until it is heard from again. */
export const watchCable = (heard: Stream.Stream<Coming, UsbmuxUnreadable> = comings()): Effect.Effect<Cable, never, Scope.Scope> =>
  Effect.gen(function* () {
    const phones = yield* SubscriptionRef.make<OnCable>(new Map());
    let plugIns = 0;
    const listen = Effect.suspend(() => {
      // usbmuxd numbers each attachment, and says only that number when the phone goes.
      const attachments = new Map<number, string>();
      return heard.pipe(
        Stream.runForEach((coming) => {
          if (coming.kind === "came") {
            if (coming.phone.connection !== "USB") return Effect.void;
            const udid = sameUdid(coming.phone.udid);
            attachments.set(coming.attachment, udid);
            return SubscriptionRef.update(phones, (now) => new Map(now).set(udid, ++plugIns));
          }
          const udid = attachments.get(coming.attachment);
          attachments.delete(coming.attachment);
          // A phone that came again before it was said to have gone is still there, by its newer attachment.
          if (udid === undefined || [...attachments.values()].includes(udid)) return Effect.void;
          return SubscriptionRef.update(phones, (now) => new Map([...now].filter(([other]) => other !== udid)));
        }),
        Effect.ensuring(SubscriptionRef.set(phones, new Map())),
      );
    });
    yield* Effect.forkScoped(listen.pipe(Effect.retry(Schedule.spaced(AGAIN_MS)), Effect.ignore));
    return {
      now: SubscriptionRef.get(phones),
      until: (test) => SubscriptionRef.changes(phones).pipe(Stream.filter(test), Stream.runHead, Effect.flatMap((found) => (found._tag === "Some" ? Effect.succeed(found.value) : Effect.never))),
    };
  });
