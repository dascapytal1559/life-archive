// @vitest-environment jsdom
// The seam's feel: what is kept, and when a press is heard or felt (never for a script's event, a repeating key, a
// page not showing, or too soon after the last; the tick a finger's alone, once a tap).
import "./testing/setup.ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEEL_KEY, PULSES, feel, feelDefaults, feelSettings, hapticBy, readFeel, resetFeel, setFeel } from "./feel.ts";

/** A sound context that counts what it is asked to play. */
function fakeAudio() {
  const played: { gain: number; from: number }[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class Fake {
    state = "running";
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    resume = vi.fn(async () => {});
    createGain() {
      const node = { gain: param(), connect: (to: unknown) => to };
      return node;
    }
    createOscillator() {
      const frequency = { ...param(), setValueAtTime: (hz: number) => played.push({ gain: 0, from: hz }) };
      return { type: "sine", frequency, connect: (to: unknown) => to, start() {}, stop() {} };
    }
    createBuffer(_channels: number, frames: number) {
      return { getChannelData: () => new Float32Array(frames) };
    }
    createBufferSource() {
      return { buffer: null, connect: (to: unknown) => to, start() {} };
    }
  }
  vi.stubGlobal("AudioContext", Fake);
  return played;
}

let now = 1000;
beforeEach(() => {
  localStorage.clear();
  resetFeel();
  now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Says what the device's main pointer is: a desk's mouse (it hovers, and is fine) or a phone's finger (coarse). */
const device = (kind: "desk" | "phone") =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: kind === "desk" ? query.includes("hover: hover") : query.includes("coarse"), media: query, addEventListener() {}, removeEventListener() {} }));

describe("the settings", () => {
  it("until something is kept: sound off on every device, a desk's included, haptics on", () => {
    expect(feelDefaults()).toEqual({ sound: false, volume: 0.5, haptics: true });
    device("desk");
    expect(readFeel(null).sound).toBe(false);
    device("phone");
    expect(readFeel(null).sound).toBe(false);
  });

  it("take each kept value that is what it should be, and the default for the rest", () => {
    const defaults = feelDefaults();
    expect(readFeel('{"sound":true,"volume":0.8,"haptics":false}', defaults)).toEqual({ sound: true, volume: 0.8, haptics: false });
    expect(readFeel('{"sound":"yes","volume":4}', defaults)).toEqual(defaults);
    expect(readFeel("not json", defaults)).toEqual(defaults);
    expect(readFeel("null", defaults)).toEqual(defaults);
    // A person who turned sound on keeps it: the default never overrides what the person set.
    device("desk");
    expect(readFeel('{"sound":true}').sound).toBe(true);
    device("phone");
    expect(readFeel('{"sound":true}').sound).toBe(true);
  });

  it("are kept on this device when changed", () => {
    setFeel({ sound: true });
    expect(JSON.parse(localStorage.getItem(FEEL_KEY)!)).toMatchObject({ sound: true, haptics: true });
    resetFeel();
    expect(feelSettings().sound).toBe(true);
  });
});

describe("the sound", () => {
  it("is not made while sound is off, and no sound context is made either", () => {
    const made = vi.fn();
    vi.stubGlobal("AudioContext", class { constructor() { made(); } });
    setFeel({ sound: false });
    feel("press", { isTrusted: true });
    feel("choose", { isTrusted: true });
    expect(made).not.toHaveBeenCalled();
  });

  it("is made for a person's press once sound is on: each kind its own voice", () => {
    const played = fakeAudio();
    setFeel({ sound: true });
    feel("press", { isTrusted: true });
    now += 45;
    feel("edge", { isTrusted: true });
    // docs/skins.md: five voices, each told apart by its pitch.
    expect(played).toHaveLength(2);
    expect(played[0].from).not.toBe(played[1].from);
  });

  it("is never made for a script's event or a key held down repeating", () => {
    const played = fakeAudio();
    setFeel({ sound: true });
    feel("press", { isTrusted: false });
    feel("choose", { isTrusted: true, repeat: true });
    expect(played).toEqual([]);
  });

  it("is never made twice within the gap, nor while the page is not showing", () => {
    const played = fakeAudio();
    setFeel({ sound: true });
    feel("step", { isTrusted: true });
    // docs/skins.md: never within 45 ms of the last sound.
    now += 44;
    feel("step", { isTrusted: true });
    expect(played).toHaveLength(1);
    now += 45;
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    feel("step", { isTrusted: true });
    expect(played).toHaveLength(1);
  });
});

describe("the haptic", () => {
  const vibrating = () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal("navigator", { vibrate });
    return vibrate;
  };

  it("is a finger's alone, and comes with what the tap did, not with the press going down", () => {
    const vibrate = vibrating();
    feel("press", { isTrusted: true, pointerType: "touch" });
    expect(vibrate).not.toHaveBeenCalled();
    // The click that follows says nothing of what pressed: it is still the finger's.
    feel("choose", { isTrusted: true });
    expect(vibrate).toHaveBeenCalledExactlyOnceWith(PULSES.choose);
  });

  it("never comes for a mouse or a key", () => {
    const vibrate = vibrating();
    feel("press", { isTrusted: true, pointerType: "mouse" });
    feel("choose", { isTrusted: true });
    feel("choose", { isTrusted: true });
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("is given the device's own way: vibration where the browser has it, a switch under the tap on an iPhone, nothing at a desk", () => {
    vibrating();
    expect(hapticBy()).toBe("vibration");
    vi.stubGlobal("navigator", {});
    device("phone");
    expect(hapticBy()).toBe("switch");
    device("desk");
    expect(hapticBy()).toBe("nothing");
    device("phone");
    setFeel({ haptics: false });
    expect(hapticBy()).toBe("nothing");
  });

  it("is the system's own on an iPhone: this file does nothing there (the switch under the tap is the control's)", () => {
    vi.stubGlobal("navigator", {});
    device("phone");
    const made = vi.spyOn(document, "createElement");
    feel("press", { isTrusted: true, pointerType: "touch" });
    feel("choose", { isTrusted: true });
    expect(made).not.toHaveBeenCalled();
  });

  it("never comes once haptics are off, or long after the press", () => {
    const vibrate = vibrating();
    setFeel({ haptics: false });
    feel("press", { isTrusted: true, pointerType: "touch" });
    feel("choose", { isTrusted: true });
    setFeel({ haptics: true });
    feel("press", { isTrusted: true, pointerType: "touch" });
    now += 5000;
    feel("choose", { isTrusted: true });
    expect(vibrate).not.toHaveBeenCalled();
  });
});
