// The seam's feel (docs/skins.md): what a press and a choice sound and feel like in the hand, said once here so every
// control of the seam answers the same way. A control calls `feel(kind, event)` where a person acts on it; nothing
// else plays a sound or shakes a phone. What moves on the screen is the stylesheets', over the skin's feel tokens
// (viewer/skin/console.tokens.css); this file is the two senses a stylesheet cannot reach.
//
// Two registers, by the owner's rule (17 November 2026): "calm on normal navigation. bouncy on rewarding actions,
// which by definition should be used sparingly because what makes something rewarding and positively reinforcing is
// that it has a ratio to the non-rewarding parts of navigating." Every kind but `reward` is the everyday one; a
// control says `reward` only for a thing the owner has named a reward, and none does yet (feel-rewards.json, the list
// tools/checks/rewards.ts holds every use to).
//
// Sound is made here (Web Audio, five short voices, no file to fetch): off on every device until the person turns
// it on (the gear's panel, viewer/console/Settings.tsx). An iPhone treats a page's Web Audio as
// ambient sound, so its silent switch silences these too and they mix with music playing rather than stop it; this
// file leaves that as it is (it never asks for the "playback" kind of sound, which the Journal's recordings rightly
// are).
// Haptics are the small tap a phone gives under the finger: the Vibration API where the browser has it (Android);
// on an iPhone, which has none, the tap the system gives a switch that a person's own touch flips (hapticBy). Both
// settings are kept on this device alone (FEEL_KEY in localStorage), and neither sound nor haptic ever answers
// anything but a person's own press.

/** What a person did, as a control says it. */
export type Feel =
  /** A press going down on something that will act (a tab, a button). */
  | "press"
  /** A choice made: the page shown changed, a thing was picked. */
  | "choose"
  /** A step along something longer than its box (a strip's scroll button). */
  | "step"
  /** A press that can do nothing more (the end of a strip): duller, so it reads as a stop. */
  | "edge"
  /**
   * A reward: a thing done that is worth marking. Brighter and longer than the rest, and rare by the owner's rule:
   * it is a reward only by its ratio to everything that is not one.
   */
  | "reward";

export interface FeelSettings {
  /** Whether a press is heard. */
  sound: boolean;
  /** How loud, from 0 to 1 (of a quiet ceiling: 1 is still under a system alert). */
  volume: number;
  /** Whether a phone that can gives a haptic under the finger. */
  haptics: boolean;
}

/** Where the choice is kept on this device. */
export const FEEL_KEY = "life-archive.console.feel";

/**
 * The settings until the person changes them: sound off on every device, a desk's included (the owner's call, 18
 * November 2026, after trying it on: "Actually everything defaults silent including my dev build. I test drove on for
 * a bit and off is better, so default off everywhere"); haptics on wherever the device can give them. The public demo
 * is no exception: it starts as the archive does.
 */
export const feelDefaults = (): FeelSettings => ({ sound: false, volume: 0.5, haptics: true });

/** The settings as kept (`stored`, FEEL_KEY's text), each one its default where it is missing or not what it should be. */
export function readFeel(stored: string | null, defaults = feelDefaults()): FeelSettings {
  let kept: Partial<Record<keyof FeelSettings, unknown>> = {};
  try {
    const parsed: unknown = stored === null ? null : JSON.parse(stored);
    if (parsed !== null && typeof parsed === "object") kept = parsed;
  } catch {
    // Text that is not the settings: the defaults.
  }
  return {
    sound: typeof kept.sound === "boolean" ? kept.sound : defaults.sound,
    volume: typeof kept.volume === "number" && kept.volume >= 0 && kept.volume <= 1 ? kept.volume : defaults.volume,
    haptics: typeof kept.haptics === "boolean" ? kept.haptics : defaults.haptics,
  };
}

let settings: FeelSettings | null = null;

const kept = (): string | null => {
  try {
    return localStorage.getItem(FEEL_KEY);
  } catch {
    return null;
  }
};

/** The settings in force. */
export const feelSettings = (): FeelSettings => (settings ??= readFeel(kept()));

/** Changes the settings, here and on this device. */
export function setFeel(change: Partial<FeelSettings>): FeelSettings {
  settings = { ...feelSettings(), ...change };
  try {
    localStorage.setItem(FEEL_KEY, JSON.stringify(settings));
  } catch {
    // A device that keeps nothing: the choice lasts while the page does.
  }
  return settings;
}

/**
 * How a tap is felt on this device:
 * - `vibration`: the browser's own (Android), which this file asks for;
 * - `switch`: an iPhone, whose Safari has no vibration but gives its haptic when a person's own tap flips a switch,
 *   so a control lays an unseen switch's label over what is tapped (links.tsx) and the system does the rest (a
 *   switch flipped by a script gave it too, until iOS 26.5);
 * - `nothing`: no way to, or haptics off.
 */
export type HapticBy = "vibration" | "switch" | "nothing";

export function hapticBy(): HapticBy {
  if (!feelSettings().haptics) return "nothing";
  const nav = globalThis.navigator as (Navigator & { vibrate?: unknown }) | undefined;
  if (typeof nav?.vibrate === "function") return "vibration";
  return globalThis.matchMedia?.("(pointer: coarse)").matches ? "switch" : "nothing";
}

/** A voice: a tone gliding from one pitch to another as it dies away, with a breath of noise at its start when asked. */
interface Voice {
  wave: OscillatorType;
  /** Hz at its start and at its end. */
  from: number;
  to: number;
  /** How long it lasts. */
  ms: number;
  /** How loud beside the others (1 the loudest). */
  level: number;
  /** A second tone at this multiple of the first, quieter (a fifth above rounds a click into a knock). */
  partial?: number;
  /** How loud a click of noise opens it (0 none). */
  click?: number;
}

/**
 * The voices. The everyday four are short enough to end before a quick second press, fall in pitch, and are pitched
 * apart so each can be told; the reward alone rises and lasts longer.
 */
export const VOICES: Record<Feel, Voice> = {
  press: { wave: "sine", from: 1900, to: 1300, ms: 16, level: 0.5, click: 0.35 },
  choose: { wave: "triangle", from: 620, to: 500, ms: 70, level: 1, partial: 1.5, click: 0.2 },
  step: { wave: "sine", from: 980, to: 760, ms: 26, level: 0.55 },
  edge: { wave: "sine", from: 150, to: 92, ms: 85, level: 0.9 },
  // The one that rises: a fifth over its note, opening upward where every other voice falls.
  reward: { wave: "triangle", from: 660, to: 880, ms: 160, level: 1, partial: 1.5, click: 0.15 },
};

/** The loudest the master ever is (volume 1): about 12 dB under full scale. */
const CEILING = 0.25;
/** No two sounds closer than this, so a held key or a double press never rattles. */
export const GAP_MS = 45;

/** What each kind does to a phone that vibrates: milliseconds on, off, on. */
export const PULSES: Record<Feel, number[]> = { press: [6], choose: [10], step: [5], edge: [9, 45, 9], reward: [12, 60, 18] };

let audio: AudioContext | null = null;
let lastSound = -Infinity;

type AudioWindow = typeof globalThis & { webkitAudioContext?: typeof AudioContext };

function context(): AudioContext | null {
  if (audio) return audio;
  const Make = globalThis.AudioContext ?? (globalThis as AudioWindow).webkitAudioContext;
  if (!Make) return null;
  audio = new Make();
  return audio;
}

/** Plays `voice` now at `volume` (0 to 1). */
function play(voice: Voice, volume: number) {
  const ctx = context();
  if (!ctx) return;
  // A browser holds the sound back until a press; this is one.
  if (ctx.state === "suspended") void ctx.resume();
  const now = ctx.currentTime;
  const length = voice.ms / 1000;
  const master = ctx.createGain();
  master.gain.value = CEILING * volume * voice.level;
  master.connect(ctx.destination);

  const tone = (frequencyScale: number, level: number) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = voice.wave;
    osc.frequency.setValueAtTime(voice.from * frequencyScale, now);
    osc.frequency.exponentialRampToValueAtTime(voice.to * frequencyScale, now + length);
    // Up in a millisecond (no click of its own), then away.
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(level, now + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + length + 0.01);
  };
  tone(1, 1);
  if (voice.partial) tone(voice.partial, 0.4);

  if (voice.click) {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * 0.004));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const noise = ctx.createBufferSource();
    const gain = ctx.createGain();
    noise.buffer = buffer;
    gain.gain.value = voice.click;
    noise.connect(gain).connect(master);
    noise.start(now);
  }
}

/** Whether `event` is a person's own press: never one a script made, and never a key held down repeating. */
const own = (event: FeelEvent | undefined) => event === undefined || (event.isTrusted !== false && !event.repeat);

/** What a control hands over of the event it answers: enough to tell a person's press from a script's or a repeat. */
export interface FeelEvent {
  isTrusted?: boolean;
  repeat?: boolean;
  pointerType?: string;
}

/** What pressed last and when: a click that follows a finger's press is the finger's, whatever the click says of itself. */
let lastPress: { pointerType: string; at: number } | null = null;
/** How long after a press a click still counts as its own. */
const PRESS_MS = 1500;

/**
 * Answers a person's act on a control: its sound, when sound is on, and its haptic on a phone that vibrates, when
 * haptics are on (an iPhone gives its own, through the switch under the tap: hapticBy). Nothing for a script's event,
 * a repeating key, a page not showing, or a second sound inside GAP_MS of the last. The haptic is a finger's alone (a
 * mouse or a key has nothing to shake) and comes with what the tap did (`choose`, `step`, `edge`, `reward`), not with
 * the press going down: one a tap.
 */
export function feel(kind: Feel, event?: FeelEvent): void {
  if (!own(event)) return;
  if (typeof document !== "undefined" && document.hidden) return;
  const now = globalThis.performance?.now() ?? Date.now();
  if (kind === "press" && event?.pointerType) lastPress = { pointerType: event.pointerType, at: now };
  const { sound, volume } = feelSettings();
  if (sound && volume > 0 && now - lastSound >= GAP_MS) {
    lastSound = now;
    play(VOICES[kind], volume);
  }
  const by = event?.pointerType || (lastPress && now - lastPress.at < PRESS_MS ? lastPress.pointerType : undefined);
  if (by === "touch" && kind !== "press" && hapticBy() === "vibration") {
    (globalThis.navigator as Navigator & { vibrate: (pattern: number[]) => boolean }).vibrate(PULSES[kind]);
  }
}

/** Answers a pointer's main button going down on a control (a press), as every control of the seam does. */
export function feelPress(event: { button: number; nativeEvent: FeelEvent }): void {
  if (event.button === 0) feel("press", event.nativeEvent);
}

/** For a test: forget the settings read, the sound context, the last sound's time and the last press. */
export function resetFeel(): void {
  settings = null;
  audio = null;
  lastSound = -Infinity;
  lastPress = null;
}
