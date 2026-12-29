// The iPhone driver over a made-up phone: a stand-in for agent-device that answers as it does, and a stand-in for the
// phone's state. Each step is checked by what the next screen shows; a missing control or an unexpected screen stops
// the run (`failed`), a locked phone stops it before anything is done (`unavailable`), and the phone is sent home and
// the runner stopped after, however the run ends; the apps a run may never open are refused.

import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { AgentDevice, AgentDeviceFailed, answerOf, signing } from "./agentDevice.ts";
import { choosePhone, connectionOf, pairedPhones, type PhoneState, resultIn } from "./device.ts";
import { look, mayOpen, openApp, type Phone, type PhoneOptions, PhoneStopped, scroll, selectorOf, tap, withPhone } from "./phone.ts";

const PHONE: PhoneState = { udid: "00008150-000A1B2C3D4E5F60", name: "a phone", connected: true, transport: "cable", unlocked: true };

/**
 * A made-up agent-device: what the screen shows after each command, by the command's first words; its session's app the
 * one opened (`app` at first), in front unless `state` says it is not.
 */
function fakeDevice(screens: { start: string[]; after: Record<string, string[]>; app?: string; state?: Record<string, unknown> }) {
  const ran: string[][] = [];
  let screen = screens.start;
  let app = screens.app;
  const layer = Layer.succeed(AgentDevice, {
    run: (args: readonly string[]) =>
      Effect.suspend(() => {
        ran.push([...args]);
        const [command, ...rest] = args;
        if (command === "open") app = rest[0];
        if (command === "appstate") return app ? Effect.succeed({ platform: "ios", appBundleId: app, source: "runner", state: "runningForeground", ...screens.state }) : Effect.fail(new AgentDeviceFailed({ command, message: "agent-device's appstate failed (SESSION_NOT_FOUND)", code: "SESSION_NOT_FOUND" }));
        if (command === "snapshot") return Effect.succeed({ nodes: screen.map((label, i) => ({ ref: `e${i}`, type: "Button", label })) });
        if (command === "wait" && rest[0] === "text") return screen.includes(rest[1]!) ? Effect.succeed({}) : Effect.fail(new AgentDeviceFailed({ command: "wait", message: "wait timed out", reason: "wait_deadline_exceeded" }));
        if (command === "wait" && rest[0] === "absent") return !screen.some((text) => rest[1] === selectorOf(text, null)) ? Effect.succeed({}) : Effect.fail(new AgentDeviceFailed({ command: "wait", message: "wait timed out", reason: "wait_deadline_exceeded" }));
        if (command === "press") {
          const label = screen.find((text) => rest[0] === selectorOf(text, "button"));
          if (!label) return Effect.fail(new AgentDeviceFailed({ command: "press", message: "no element matched", code: "COMMAND_FAILED" }));
          screen = screens.after[`press ${label}`] ?? screen;
          return Effect.succeed({});
        }
        const key = `${command} ${rest[0] ?? ""}`.trim();
        screen = screens.after[key] ?? screen;
        return Effect.succeed({});
      }),
  });
  return { layer, ran };
}

const options = (extra: Partial<PhoneOptions> = {}): PhoneOptions => ({ allowedApps: ["com.example.tides"], stepTimeoutMs: 10, openTimeoutMs: 10, readState: Effect.succeed(PHONE), ...extra });

const SCREENS = {
  start: ["Home screen"],
  after: {
    "open com.example.tides": ["Open menu"],
    "press Open menu": ["Help and support", "Close"],
    "scroll bottom": ["Help and support", "Log out"],
    "press Help and support": ["Data privacy"],
    home: ["Home screen"],
  },
};

describe("a run on the phone", () => {
  it.effect("opens the app afresh, taps by the controls' labels, checks each next screen, and sends the phone home after", () =>
    Effect.gen(function* () {
      const device = fakeDevice(SCREENS);
      yield* withPhone(options(), (phone) =>
        Effect.gen(function* () {
          yield* openApp(phone, "com.example.tides", "Open menu");
          yield* tap(phone, "open the menu", "Open menu", { shows: "Help and support" });
          yield* scroll(phone, "to the foot", "bottom");
          yield* tap(phone, "open help", "Help and support", { shows: "Data privacy" });
        })).pipe(Effect.provide(device.layer));
      expect(device.ran).toEqual([
        ["open", "com.example.tides", "--relaunch"], ["wait", "text", "Open menu", "10"],
        ["appstate"], ["press", 'role=button label="Open menu"'], ["wait", "text", "Help and support", "10"],
        ["appstate"], ["scroll", "bottom", "--settle"],
        ["appstate"], ["press", 'role=button label="Help and support"'], ["wait", "text", "Data privacy", "10"],
        ["home"], ["close", "--shutdown"],
      ]);
    }));

  it.effect("stops at a missing control and at an unexpected screen, naming the step, and still sends the phone home", () =>
    Effect.gen(function* () {
      const missing = fakeDevice(SCREENS);
      const stopped = yield* Effect.flip(withPhone(options(), (phone) =>
        Effect.gen(function* () {
          yield* openApp(phone, "com.example.tides", "Open menu");
          yield* tap(phone, "open privacy", "Data privacy", { shows: "Download data" });
        })).pipe(Effect.provide(missing.layer)));
      expect(stopped).toMatchObject({ step: "open privacy", kind: "failed", message: expect.stringContaining('a missing control: "Data privacy"') });
      expect(missing.ran.slice(-2)).toEqual([["home"], ["close", "--shutdown"]]);

      const unexpected = fakeDevice(SCREENS);
      const wrong = yield* Effect.flip(withPhone(options(), (phone) =>
        Effect.gen(function* () {
          yield* openApp(phone, "com.example.tides", "Open menu");
          yield* tap(phone, "open the menu", "Open menu", { shows: "Account" });
        })).pipe(Effect.provide(unexpected.layer)));
      expect(wrong).toMatchObject({ step: "open the menu", kind: "failed", message: 'an unexpected screen: "Account" did not show within 0.01 s' });
      expect(unexpected.ran.filter(([command]) => command === "press")).toHaveLength(1);
    }));

  it.effect("waits for a dialog's control to go after a tap", () =>
    Effect.gen(function* () {
      const device = fakeDevice({ app: "com.example.tides", start: ["Download data"], after: { "press Download data": ["Cancel", "Yes"], "press Yes": ["Download data"] } });
      yield* withPhone(options(), (phone) =>
        Effect.gen(function* () {
          yield* tap(phone, "ask", "Download data", { shows: "Cancel" });
          yield* tap(phone, "confirm", "Yes", { gone: "Cancel" });
        })).pipe(Effect.provide(device.layer));
      expect(device.ran).toContainEqual(["wait", "absent", 'label="Cancel"', "10"]);
    }));

  it.effect("does nothing on a locked phone, or one not on the cable, and says it is unavailable", () =>
    Effect.gen(function* () {
      const device = fakeDevice(SCREENS);
      const locked = yield* Effect.flip(withPhone(options({ readState: Effect.succeed({ ...PHONE, unlocked: false }) }), () => Effect.void).pipe(Effect.provide(device.layer)));
      expect(locked).toMatchObject({ step: "find the iPhone", kind: "unavailable", message: "the iPhone a phone is locked" });
      const away = yield* Effect.flip(withPhone(options({ readState: Effect.succeed({ ...PHONE, connected: false, unlocked: false }) }), () => Effect.void).pipe(Effect.provide(device.layer)));
      expect(away).toMatchObject({ kind: "unavailable", message: expect.stringContaining("not connected") });
      expect(device.ran).toEqual([]);
    }));

  it.effect("calls a step unavailable, not failed, when the phone locked under it", () =>
    Effect.gen(function* () {
      let reads = 0;
      const readState = Effect.sync(() => (++reads > 1 ? { ...PHONE, unlocked: false } : PHONE));
      const device = fakeDevice(SCREENS);
      const stopped = yield* Effect.flip(withPhone(options({ readState }), (phone) => tap(phone, "open help", "Help and support", { shows: "Data privacy" })).pipe(Effect.provide(device.layer)));
      expect(stopped).toMatchObject({ step: "open help", kind: "unavailable", message: "the iPhone locked during the step" });
    }));

  it.effect("reads, taps and scrolls nothing unless an app the run was given is in front, as its runner says now", () =>
    Effect.gen(function* () {
      const steps = { look: (phone: Phone) => look(phone, "look"), tap: (phone: Phone) => tap(phone, "tap", "Open menu", { shows: "Open menu" }), scroll: (phone: Phone) => scroll(phone, "scroll", "down") };
      const screen = { start: ["Open menu"], after: {} };
      const inFront = fakeDevice({ ...screen, app: "com.example.tides" });
      expect(yield* steps.look({ options: options(), state: PHONE }).pipe(Effect.provide(inFront.layer))).toEqual([{ ref: "e0", type: "Button", label: "Open menu" }]);
      const refused = [
        { given: options(), device: { ...screen }, why: /SESSION_NOT_FOUND/ },
        { given: options(), device: { ...screen, app: "com.example.other" }, why: /not in an app it was given/ },
        { given: options({ allowedApps: ["com.apple.MobileSMS"] }), device: { ...screen, app: "com.apple.MobileSMS" }, why: /not in an app it was given/ },
        { given: options(), device: { ...screen, app: "com.example.tides", state: { state: "runningBackground" } }, why: /not the app in front/ },
        { given: options(), device: { ...screen, app: "com.example.tides", state: { source: "session", state: undefined } }, why: /not the app in front/ },
      ];
      for (const { given, device: made, why } of refused) {
        for (const [name, step] of Object.entries(steps)) {
          const device = fakeDevice(made);
          const stopped = (yield* Effect.flip((step as (phone: Phone) => Effect.Effect<unknown, PhoneStopped, AgentDevice>)({ options: given, state: PHONE }).pipe(Effect.provide(device.layer)))) as PhoneStopped;
          expect(stopped).toMatchObject({ step: name, kind: "failed", message: expect.stringMatching(why) });
          expect(device.ran).toEqual([["appstate"]]);
        }
      }
    }));

  it.effect("never opens an app the run was not given, nor messaging, mail, photos, banking or settings whatever it was given", () =>
    Effect.gen(function* () {
      expect(mayOpen("com.example.tides", ["com.example.tides"])).toBe(true);
      expect(mayOpen("com.example.other", ["com.example.tides"])).toBe(false);
      for (const app of ["com.apple.MobileSMS", "net.whatsapp.WhatsApp", "com.apple.mobilemail", "com.apple.mobileslideshow", "com.apple.Preferences"]) expect(mayOpen(app, [app])).toBe(false);
      const device = fakeDevice(SCREENS);
      const stopped = yield* Effect.flip(withPhone(options({ allowedApps: ["com.apple.MobileSMS"] }), (phone) => openApp(phone, "com.apple.MobileSMS", "Messages")).pipe(Effect.provide(device.layer)));
      expect(stopped).toBeInstanceOf(PhoneStopped);
      expect(stopped).toMatchObject({ kind: "failed", message: "com.apple.MobileSMS is not an app this run may open" });
      expect(device.ran.some(([command]) => command === "open")).toBe(false);
    }));
});

describe("agent-device's answers and signing", () => {
  it("reads --json's success and failure", () => {
    expect(answerOf("home", '{"success":true,"data":{"message":"Home"}}')).toEqual({ message: "Home" });
    expect(answerOf("wait", '{"success":false,"error":{"code":"COMMAND_FAILED","message":"wait timed out","details":{"reason":"wait_deadline_exceeded"}}}')).toMatchObject({ code: "COMMAND_FAILED", reason: "wait_deadline_exceeded" });
    // Its own words may quote the screen, so none of them is kept: its code and reason alone.
    expect(answerOf("press", '{"success":false,"error":{"code":"COMMAND_FAILED","message":"no match near Lunch with Ada"}}')).toMatchObject({ message: "agent-device's press failed (COMMAND_FAILED)" });
    expect(answerOf("home", "not json")).toMatchObject({ message: "agent-device printed no JSON" });
  });

  it("signs the runner with the team and bundle .env.local names, and says which is missing", () => {
    expect(signing((key) => ({ IPHONE_TEAM_ID: "ABCDE12345", IPHONE_RUNNER_BUNDLE_ID: "com.example.runner" })[key])).toEqual({ team: "ABCDE12345", bundle: "com.example.runner" });
    expect(signing(() => undefined)).toEqual({ missing: ["IPHONE_TEAM_ID", "IPHONE_RUNNER_BUNDLE_ID"] });
  });
});

describe("the iPhone this Mac uses", () => {
  const listed = {
    devices: [
      // On the cable for hours, its CoreDevice tunnel idle: devicectl says `disconnected`, which says nothing of the cable.
      { hardwareProperties: { reality: "physical", platform: "iOS", udid: PHONE.udid }, connectionProperties: { pairingState: "paired", tunnelState: "disconnected", transportType: "wired" }, deviceProperties: { name: "a phone" } },
      { hardwareProperties: { reality: "simulated", platform: "iOS", udid: "SIM" }, connectionProperties: { pairingState: "paired", tunnelState: "disconnected" }, deviceProperties: { name: "a simulator" } },
      { hardwareProperties: { reality: "physical", platform: "watchOS", udid: "WATCH" }, connectionProperties: { pairingState: "paired" }, deviceProperties: { name: "a watch" } },
    ],
  };

  it("is read from what devicectl wrote, refusing a file it did not finish", () => {
    expect(resultIn('{"info":{},"result":{"devices":[]}}')).toEqual({ devices: [] });
    expect(() => resultIn('{"info":{},"res')).toThrow(SyntaxError);
  });

  it("is the one physical iPhone paired, or the one IPHONE_UDID names", () => {
    const phones = pairedPhones(listed);
    expect(phones).toEqual([{ udid: PHONE.udid, name: "a phone", tunnel: false }]);
    expect(choosePhone(phones, undefined)?.udid).toBe(PHONE.udid);
    expect(choosePhone(phones, "OTHER")).toBeNull();
    expect(choosePhone([...phones, { ...phones[0]!, udid: "SECOND" }], undefined)).toBeNull();
  });

  it("is connected as usbmuxd lists it: by USB on the cable (on the network too or not), else on the network, else not at all", () => {
    const [phone] = pairedPhones(listed);
    const usb = { udid: PHONE.udid, connection: "USB" };
    const network = { udid: PHONE.udid, connection: "Network" };
    const another = { udid: "00008150-000F0E0D0C0B0A09", connection: "USB" };
    expect(connectionOf(phone!, [usb])).toEqual({ udid: PHONE.udid, name: "a phone", connected: true, transport: "cable" });
    expect(connectionOf(phone!, [network, usb])).toMatchObject({ connected: true, transport: "cable" });
    expect(connectionOf(phone!, [network, another])).toMatchObject({ connected: true, transport: "network" });
    expect(connectionOf(phone!, [another])).toMatchObject({ connected: false, transport: null });
    expect(connectionOf(phone!, [])).toMatchObject({ connected: false, transport: null });
  });

  it("is the same phone however usbmuxd writes its serial: without the dash, in another case, or with a suffix after ':'", () => {
    const [phone] = pairedPhones(listed);
    const bare = PHONE.udid.replace("-", "");
    for (const udid of [bare, bare.toLowerCase(), `${PHONE.udid}:1`]) {
      expect(connectionOf(phone!, [{ udid, connection: "USB" }])).toMatchObject({ udid: PHONE.udid, connected: true, transport: "cable" });
    }
    expect(connectionOf(phone!, [{ udid: "00008150000F0E0D0C0B0A09", connection: "USB" }])).toMatchObject({ connected: false, transport: null });
  });

  it("is on the network, when usbmuxd does not list it, while CoreDevice's tunnel to it is up (Wi-Fi with \"Show this iPhone when on Wi-Fi\" off)", () => {
    const [phone] = pairedPhones({ devices: [{ ...listed.devices[0], connectionProperties: { pairingState: "paired", tunnelState: "connected", transportType: "localNetwork" } }] });
    expect(phone).toMatchObject({ tunnel: true });
    expect(connectionOf(phone!, [])).toEqual({ udid: PHONE.udid, name: "a phone", connected: true, transport: "network" });
    expect(connectionOf(phone!, [{ udid: PHONE.udid, connection: "USB" }])).toMatchObject({ connected: true, transport: "cable" });
  });
});
