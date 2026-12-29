// Acting on the owner's iPhone (docs/iphone.md), step by step, each step checked: an app opened by its bundle id and
// waited for by words its first screen shows, a control tapped by its accessibility label and the next screen's words
// waited for, a list scrolled, and the phone sent home at the end. agent-device (agentDevice.ts) does each, through its
// XCTest runner on the phone, so a run never touches the Mac's screen, pointer or keyboard; it needs the phone connected
// and unlocked (device.ts), and works only on what an app exposes to accessibility (its labelled buttons and text).
//
// A step that does not see what it should stops the run (PhoneStopped, naming the step); nothing is tried again. Its
// kind says what the job does next: `unavailable` (the phone is not connected, or locked, or locked part way: try
// another time) or `failed` (an unexpected screen, a control missing, an app it may not open: someone must look).
// Nothing logs a word the phone shows but the labels the run itself asked for, and nothing is read, tapped or scrolled
// but in an app the run was given, in front (inAllowedApp): the owner holds the phone, and may have gone to another.

import { Data, Effect } from "effect";
import { AgentDevice, type AgentDeviceFailed } from "./agentDevice.ts";
import { type DeviceUnreadable, phoneState, type PhoneState } from "./device.ts";

/**
 * Apps a run never opens, reads or acts in, whatever its caller allows, by bundle id: messaging, mail, photos, banking, payments and the
 * phone's own settings and calls. A run opens only apps its caller names besides.
 */
export const NEVER_OPENED: readonly string[] = [
  "com.apple.MobileSMS", "net.whatsapp.WhatsApp", "com.facebook.Messenger", "org.whispersystems.signal", "ph.telegra.Telegraph", "com.tencent.xin", "com.hammerandchisel.discord",
  "com.burbn.instagram", "com.facebook.Facebook", "com.atebits.Tweetie2", "com.toyopagroup.picaboo", "jp.naver.line", "com.tinyspeck.chatlyio", "com.microsoft.skype.teams",
  "com.apple.mobilemail", "com.google.Gmail", "com.microsoft.Office.Outlook", "com.readdle.smartemail",
  "com.apple.mobileslideshow", "com.apple.camera", "com.google.photos",
  "com.apple.Preferences", "com.apple.mobilephone", "com.apple.facetime", "com.apple.MobileAddressBook", "com.apple.Passbook", "com.apple.Passwords",
  "com.commbank.netbank", "com.anz.ANZ-Plus", "au.com.nab.mobile", "au.com.westpac.banking", "au.com.ingdirect.mobile", "au.com.up.money", "com.yourcompany.PPClient", "com.revolut.revolut", "com.transferwise.Transferwise",
];

export class PhoneStopped extends Data.TaggedError("PhoneStopped")<{
  readonly step: string;
  readonly kind: "unavailable" | "failed";
  readonly message: string;
  /** Whether the step's control was pressed, and it stopped waiting for what the press does. */
  readonly pressed?: true;
}> {}

export interface PhoneOptions {
  /** Bundle ids of the apps this run may open, read and act in; NEVER_OPENED is refused whatever this says. */
  readonly allowedApps: readonly string[];
  readonly log?: (line: string) => void;
  /** How long a step waits for what it expects (20 s), and an app for its first screen (30 s). */
  readonly stepTimeoutMs?: number;
  readonly openTimeoutMs?: number;
  /** How the phone's state is read: device.ts's phoneState (a test's own stands in). */
  readonly readState?: Effect.Effect<PhoneState, DeviceUnreadable>;
}

/** A run on the phone. */
export interface Phone {
  readonly options: PhoneOptions;
  readonly state: PhoneState;
}

const stop = (step: string, kind: PhoneStopped["kind"], message: string) => new PhoneStopped({ step, kind, message });

/** Whether `bundleId` may be opened, read and acted in under `allowed`. */
export const mayOpen = (bundleId: string, allowed: readonly string[]): boolean => !NEVER_OPENED.includes(bundleId) && allowed.includes(bundleId);

/**
 * agent-device's failure as the step's: `unavailable` when the phone was locked or went away under it (asked of the
 * phone again, since agent-device's words are not a contract), else `failed`.
 */
const asStop = (phone: Phone, step: string) => (error: AgentDeviceFailed | DeviceUnreadable | PhoneStopped): Effect.Effect<never, PhoneStopped> =>
  error._tag === "PhoneStopped"
    ? Effect.fail(error)
    : Effect.flatMap(Effect.result(phone.options.readState ?? phoneState), (now) =>
      Effect.fail(now._tag === "Success" && (!now.success.connected || !now.success.unlocked)
        ? stop(step, "unavailable", `the iPhone ${now.success.connected ? "locked" : "went away"} during the step`)
        : stop(step, "failed", error.message)));

/** Runs agent-device's `args` as `step`. */
const command = (phone: Phone, step: string, args: readonly string[]) => Effect.flatMap(AgentDevice, (device) => device.run(args)).pipe(Effect.catch(asStop(phone, step)));

/** Waits until the screen shows `text` (a label, identifier or value), or stops the step (`failed`, an unexpected screen). */
export const waitFor = (phone: Phone, step: string, text: string, timeoutMs = phone.options.stepTimeoutMs ?? 20_000) =>
  Effect.flatMap(AgentDevice, (device) => device.run(["wait", "text", text, String(timeoutMs)])).pipe(
    Effect.catch((error) => (error.reason === "wait_deadline_exceeded" ? Effect.fail(stop(step, "failed", `an unexpected screen: "${text}" did not show within ${timeoutMs / 1000} s`)) : asStop(phone, step)(error))),
    Effect.asVoid,
  );

/** Opens the app `bundleId` (one the run may open) afresh, and waits for `expect`, words its first screen shows. */
export const openApp = (phone: Phone, bundleId: string, expect: string) =>
  Effect.gen(function* () {
    const step = `open ${bundleId}`;
    if (!mayOpen(bundleId, phone.options.allowedApps)) return yield* stop(step, "failed", `${bundleId} is not an app this run may open`);
    yield* command(phone, step, ["open", bundleId, "--relaunch"]);
    yield* waitFor(phone, step, expect, phone.options.openTimeoutMs ?? 30_000);
    phone.options.log?.(`${step}: open`);
  });

/**
 * Stops the step (`failed`) unless the app in front is one the run was given: agent-device's session is of an app the
 * run may open, and its runner, asked now, says that app is in the foreground. A session with no runner to ask, or no
 * app, is stopped too.
 */
const inAllowedApp = (phone: Phone, step: string) =>
  Effect.gen(function* () {
    const { appBundleId, source, state } = yield* command(phone, step, ["appstate"]);
    if (typeof appBundleId !== "string" || !mayOpen(appBundleId, phone.options.allowedApps)) return yield* stop(step, "failed", "the run is not in an app it was given");
    if (source !== "runner" || state !== "runningForeground") return yield* stop(step, "failed", `${appBundleId} is not the app in front`);
  });

/** The labels on the screen of the app in front, one the run was given, each with its agent-device reference and type. */
export const look = (phone: Phone, step: string) =>
  Effect.gen(function* () {
    yield* inAllowedApp(phone, step);
    const { nodes } = yield* command(phone, step, ["snapshot", "-i"]);
    return ((nodes ?? []) as Array<{ ref?: string; type?: string; label?: string }>).flatMap(({ ref = "", type = "", label }) => (label ? [{ ref, type, label }] : []));
  });

/** agent-device's selector for the control of `role` labelled exactly `label`. */
export const selectorOf = (label: string, role: string | null) => `${role ? `role=${role} ` : ""}label=${JSON.stringify(label)}`;

/**
 * Taps the control labelled exactly `label` (a button, unless `role` says another, or null for any), then waits for
 * `expect`. A label on no control of the screen stops the step (`failed`, a missing control).
 */
export const tap = (phone: Phone, step: string, label: string, expect: Expect, { role = "button" }: { role?: string | null } = {}) =>
  Effect.gen(function* () {
    yield* inAllowedApp(phone, step);
    yield* command(phone, step, ["press", selectorOf(label, role)]).pipe(
      Effect.mapError((stopped) => (stopped.kind === "failed" ? stop(step, "failed", `a missing control: "${label}" (${stopped.message})`) : stopped)),
    );
    phone.options.log?.(`${step}: tapped "${label}"`);
    yield* ("gone" in expect ? waitGone(phone, step, expect.gone) : waitFor(phone, step, expect.shows)).pipe(
      Effect.mapError(({ kind, message }) => new PhoneStopped({ step, kind, message, pressed: true })),
    );
  });

/** What a tap waits for: words the next screen shows, or a control (by its label) the tap takes away, a dialog's. */
export type Expect = { shows: string } | { gone: string };

/** Waits until no control labelled `label` is on the screen, or stops the step (`failed`). */
export const waitGone = (phone: Phone, step: string, label: string, timeoutMs = phone.options.stepTimeoutMs ?? 20_000) =>
  Effect.flatMap(AgentDevice, (device) => device.run(["wait", "absent", selectorOf(label, null), String(timeoutMs)])).pipe(
    Effect.catch((error) => (error.reason === "wait_deadline_exceeded" ? Effect.fail(stop(step, "failed", `an unexpected screen: "${label}" was still there after ${timeoutMs / 1000} s`)) : asStop(phone, step)(error))),
    Effect.asVoid,
  );

/** Scrolls the screen of an app the run was given (`down`, `up`, `top` or `bottom`) and waits for it to settle. */
export const scroll = (phone: Phone, step: string, where: "down" | "up" | "top" | "bottom") =>
  Effect.gen(function* () {
    yield* inAllowedApp(phone, step);
    yield* command(phone, step, ["scroll", where, "--settle"]);
  });

/** Sends the phone to its home screen. */
export const home = (phone: Phone) => command(phone, "go home", ["home"]).pipe(Effect.asVoid);

/**
 * Runs `work` on the phone when it is connected and unlocked (else stops `unavailable` before anything is done), and
 * sends it home and ends agent-device's session (its runner stopped) however the work ends, a signal too.
 */
export const withPhone = <A, E, R>(options: PhoneOptions, work: (phone: Phone) => Effect.Effect<A, E, R>): Effect.Effect<A, E | PhoneStopped, R | AgentDevice> =>
  Effect.gen(function* () {
    const state = yield* (options.readState ?? phoneState).pipe(Effect.mapError((error) => stop("find the iPhone", "unavailable", error.message)));
    if (!state.connected) return yield* stop("find the iPhone", "unavailable", `the iPhone ${state.name} is not connected (plug it in by cable)`);
    if (!state.unlocked) return yield* stop("find the iPhone", "unavailable", `the iPhone ${state.name} is locked`);
    const phone: Phone = { options, state };
    return yield* work(phone).pipe(
      Effect.ensuring(
        Effect.flatMap(AgentDevice, (device) => device.run(["home"]).pipe(Effect.ignore, Effect.andThen(device.run(["close", "--shutdown"]).pipe(Effect.ignore)))),
      ),
    );
  });
