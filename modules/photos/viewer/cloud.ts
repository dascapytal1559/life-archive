// The Cloud's drawing: every photo one particle, drawn with plain WebGL (no library). The particles move as one from
// an arrangement to the next (layouts.ts says where each goes); from far a particle is a dot of its photo's colour,
// nearer it is its tile of the atlas, and close in the nearest few are drawn over with their small pictures, so the
// way from a dot to a photograph never breaks. A tap on one chooses it (the page opens its card); the keyboard points at
// one (point: ringed, brought into view, the slow spin resting), as the page's keys move it.
//
// Its own colours are the skin's tokens (CLOUD_COLOURS, CLOUD_NUMBERS: the ground, the globe's sea, land, coasts and
// borders, the guide dots, a dot with no colour to show, how much ink a dot takes, how much it glows, a tile's corner),
// which the page reads where the Cloud sits and hands over as a palette (cloudPalette, setPalette) whenever the look or
// the skin changes; it draws nothing before it has one. A photo's own colour is the photo's, worked out from its
// pixels: never a token, and never read back out of the Cloud.
//
// It draws only when something changes: a new palette, a move of the camera (a hand, a key, the zoom, easing to rest),
// a morph, the slow spin, a photo chosen or pointed at, a picture arrived. Resting, it asks for no frame at all (the
// particles' sway then rests too); the spin's wait is a timer, not frames. It stops with its page (destroy).

import type { Colour, Numbers, Palette } from "life-archive/sdk/viewer.ts";
import { ATLAS_COLUMNS, ATLAS_PER_PAGE } from "../wire.ts";
import { globeDots } from "./globe.ts";
import { guideCount, LAYOUTS, SHAPE_DOTS, type Arrangement, type Label, type Layout, type LayoutInput } from "./layouts.ts";
import { clearOf, outline } from "./outside.ts";

const FOV = 0.66;
/** A particle's size in the Cloud's own units. */
const SIZE = 0.0096;
/** The most atlas pages drawn (a shader's samplers are few): 8 pages are 32,768 photos. */
const MOST_PAGES = 8;
/** How many small pictures are drawn over the nearest particles at once, and from what size on the screen (CSS pixels). */
const MOST_NEAR = 36;
const NEAR_FROM = 46;
const PHONE = "(max-width: 899px)";
/** How long the Cloud rests after a hand or a key before its slow spin begins (ms). */
const SPIN_AFTER = 2600;
/** How near its goal the camera must come to be at rest (radians, and a share of its distance). */
const SETTLED = 1e-5;
/** A photo the keyboard points at is brought into view when it lies nearer the edge than this share of the view. */
const VIEW_MARGIN = 0.12;
/** The room an arrangement with labels outside it keeps for them at each end of the view's shorter side (CSS pixels): half a label and the page's margin on a phone. */
const LABEL_ROOM = 23;

/** The skin's colour tokens the Cloud draws with (photos.tokens.css, and the console's page). */
export const CLOUD_COLOURS = ["--c-page", "--c-text", "--photos-guide", "--photos-land", "--photos-coast", "--photos-border", "--photos-sea", "--photos-dot-plain"] as const;
/** The skin's number tokens it draws with: how much of the ink a dot takes, how much the dots glow (0: no glow pass), a tile's corner. */
export const CLOUD_NUMBERS = ["--photos-ink-mix", "--photos-glow", "--photos-tile-corner"] as const;
export type CloudColour = (typeof CLOUD_COLOURS)[number];
export type CloudNumber = (typeof CLOUD_NUMBERS)[number];

type Rgb = readonly [number, number, number];
/** What the Cloud draws with, as its shaders take it: each colour red, green and blue from 0 to 1. */
export interface CloudPalette {
  /** The ground (the page), also what a photo behind the globe fades to. */
  readonly ground: Rgb;
  /** The ink a dot is tinted with, and by how much (0 to 1). */
  readonly ink: Rgb;
  readonly inkMix: number;
  /** The guide dots in Rings and Colour, and the globe's land, coasts, borders and sea. */
  readonly guide: Rgb;
  readonly land: Rgb;
  readonly coast: Rgb;
  readonly border: Rgb;
  readonly sea: Rgb;
  /** A photo with no colour to show: every dot with colours switched off, and a tile whose picture has not come yet. */
  readonly plain: Rgb;
  /** How strongly the dots glow, added up under them (0: not at all, and no pass drawn for it). */
  readonly glow: number;
  /** A tile's corner as a share of its half-width (the CSS token is a share of its width, as the near pictures' corner). */
  readonly corner: number;
}

const rgb = (c: Colour): Rgb => [c.r / 255, c.g / 255, c.b / 255];

/** The palette the Cloud draws with, from the skin's tokens as the reader gives them (useColours, useNumbers). */
export function cloudPalette(colours: Palette<CloudColour>, numbers: Numbers<CloudNumber>): CloudPalette {
  return {
    ground: rgb(colours["--c-page"]),
    ink: rgb(colours["--c-text"]),
    inkMix: numbers["--photos-ink-mix"],
    guide: rgb(colours["--photos-guide"]),
    land: rgb(colours["--photos-land"]),
    coast: rgb(colours["--photos-coast"]),
    border: rgb(colours["--photos-border"]),
    sea: rgb(colours["--photos-sea"]),
    plain: rgb(colours["--photos-dot-plain"]),
    glow: numbers["--photos-glow"],
    corner: numbers["--photos-tile-corner"] * 2,
  };
}

const VERTEX = `
  attribute vec3 aFrom, aTo, aColor; attribute float aTile, aSeed, aGuide;
  uniform mat4 uMVP; uniform float uT, uTime, uPx, uSize, uGrow, uGlobe, uSolid, uNoColours; uniform vec3 uEye, uPlainColor;
  varying vec3 vColor; varying vec2 vCell; varying float vPage, vSize, vGuide, vHidden, vGlobe;
  void main() {
    float t = clamp((uT - aSeed * 0.35) / 0.65, 0.0, 1.0), e = t * t * (3.0 - 2.0 * t), arc = sin(e * 3.14159265);
    vec3 p = mix(aFrom, aTo, e);
    // On the way, the cloud draws in and turns a little, then opens out again.
    float turn = arc * (0.7 + aSeed * 0.9), c = cos(turn), s = sin(turn);
    p.xz = mat2(c, -s, s, c) * p.xz;
    p *= 1.0 - 0.3 * arc;
    p += 0.0025 * vec3(sin(uTime * 0.7 + aSeed * 40.0), cos(uTime * 0.6 + aSeed * 31.0), sin(uTime * 0.5 + aSeed * 23.0));
    gl_Position = uMVP * vec4(p, 1.0);
    // Behind the globe, where the line from the eye to it passes through the ball, a particle is hidden.
    vec3 d = p - uEye;
    float along = clamp(-dot(uEye, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
    vHidden = uGlobe * (1.0 - smoothstep(uSolid * 0.985, uSolid * 0.998, length(uEye + d * along))) * step(along, 0.999);
    float size = uSize * uPx / gl_Position.w * uGrow;
    // On the globe its coasts and borders are drawn a little bigger than the land's fill, and the fill a little bigger than elsewhere.
    if (aGuide > 1.5 && aGuide < 3.5) size = min(size * mix(0.42, aGuide < 2.5 ? 0.62 : 0.56, uGlobe), mix(4.5, 6.0, uGlobe));
    else if (aGuide > 0.5) size = min(size * mix(0.42, 0.52, uGlobe), mix(4.5, 5.0, uGlobe));
    // With colours switched off every photo is the same quiet colour.
    vSize = size; vColor = mix(aColor, uPlainColor, uNoColours); vGuide = aGuide; vGlobe = uGlobe;
    // A tile's page and its place in the page, worked out here where numbers are exact.
    float page = floor(aTile / ${ATLAS_PER_PAGE}.0), within = aTile - page * ${ATLAS_PER_PAGE}.0;
    vPage = page; vCell = vec2(mod(within, ${ATLAS_COLUMNS}.0), floor(within / ${ATLAS_COLUMNS}.0));
    gl_PointSize = clamp(size, 1.6, 220.0);
  }`;

const FRAGMENT = `
  precision mediump float;
  uniform sampler2D uAtlas[${MOST_PAGES}];
  uniform vec3 uGround, uInk, uGuideColor, uLandColor, uCoastColor, uBorderColor, uSeaColor; uniform float uGlowPass, uGlow, uInkMix, uCorner, uPlain;
  varying vec3 vColor; varying vec2 vCell; varying float vPage, vSize, vGuide, vHidden, vGlobe;
  const vec3 LUMA = vec3(0.213, 0.715, 0.072);
  vec3 tile(vec2 uv) {
    ${Array.from({ length: MOST_PAGES }, (_, i) => `if (vPage < ${i}.5) return texture2D(uAtlas[${i}], uv).rgb;`).join("\n    ")}
    return vColor;
  }
  void main() {
    vec2 q = abs(gl_PointCoord - 0.5) * 2.0;
    if (uGlowPass > 0.5) {
      float d = length(q);
      if (d > 1.0 || vGuide > 0.5) discard;
      gl_FragColor = vec4(vColor * (1.0 - d) * (1.0 - d) * 0.085 * uGlow * (1.0 - smoothstep(5.0, 13.0, vSize / 3.4)) * (1.0 - vHidden), 1.0);
      return;
    }
    if (vGuide > 0.5) {
      // The far side of the globe is left out, so that its land does not show through the near side's.
      if (length(q) > 1.0 || vHidden > 0.5) discard;
      gl_FragColor = vec4(mix(uGuideColor, vGuide > 3.5 ? uSeaColor : vGuide > 2.5 ? uBorderColor : vGuide > 1.5 ? uCoastColor : uLandColor, vGlobe), 1.0);
      return;
    }
    // A dot far off, a square with rounded corners once it is big enough to be a picture.
    float picture = smoothstep(7.0, 15.0, vSize);
    // Its corner the skin's (--photos-tile-corner), the same rounded square as the near pictures' over it.
    vec2 d = q - (1.0 - uCorner);
    float box = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uCorner;
    if (mix(length(q) - 1.0, box, picture) > 0.0) discard;
    vec3 col = clamp(mix(vec3(dot(vColor, LUMA)), vColor, 1.3), 0.0, 1.0);
    col = mix(col, uInk, uInkMix);
    if (picture > 0.0 && uPlain < 0.5) col = mix(col, tile((vCell + 0.02 + gl_PointCoord * 0.96) / ${ATLAS_COLUMNS}.0), picture);
    // A photo behind the globe is only a ghost of itself.
    gl_FragColor = vec4(mix(col, uGround, vHidden * 0.9), 1.0);
  }`;

export interface CloudParts {
  readonly surface: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly labels: HTMLElement;
  readonly near: HTMLElement;
  readonly ring: HTMLElement;
}

export interface CloudData {
  readonly input: LayoutInput;
  /** Each atlas page's address. */
  readonly pages: readonly string[];
  /** A photo's small picture's address. */
  readonly thumb: (slot: number) => string;
}

export interface CloudEvents {
  /** A photo chosen (tapped), or -1 for none. */
  readonly chosen: (slot: number) => void;
  /** The photo under the pointer and where, or -1. */
  readonly hovered: (slot: number, x: number, y: number) => void;
  /** Whether the view is close in (the page's words step aside). */
  readonly close: (near: boolean) => void;
  /** The photo the keyboard points at and where it is drawn now (the canvas's CSS pixels), or -1 (none, or out of sight, or a card open). */
  readonly pointed: (slot: number, x: number, y: number) => void;
}

export class Cloud {
  private readonly gl: WebGLRenderingContext;
  private readonly n: number;
  private readonly total: number;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  private readonly fromBuffer: WebGLBuffer;
  private readonly toBuffer: WebGLBuffer;
  private readonly made = new Map<Arrangement, Layout>();
  private current: Layout;
  /** The arrangement the particles are leaving, while they move. */
  private leaving: Layout | null = null;
  private eye: readonly [number, number, number] = [0, 0, 3];
  private view: Arrangement;
  /** What it draws with: none until the page hands it the skin's (setPalette). */
  private palette: CloudPalette | null = null;
  /** The atlas pages whose pictures have not come yet, each drawn meanwhile in the palette's plain colour. */
  private readonly waiting = new Map<number, WebGLTexture | null>();
  private readonly cam = { yaw: 0, pitch: 0, dist: 3, target: [0, 0, 0] as number[] };
  private readonly goal = { yaw: 0, pitch: 0, dist: 3, target: [0, 0, 0] as number[] };
  private readonly mvp = new Float32Array(16);
  private width = 1;
  private height = 1;
  private morph = 1;
  private morphing = false;
  private clock = 0;
  private before = 0;
  private touched = 0;
  private hover = -1;
  private chosen = -1;
  /** The photo the keyboard points at, or -1. */
  private cursor = -1;
  /** Where the photo the keyboard points at was last told to the page (`pointed`): its slot and place, rounded. */
  private toldPoint = "-1";
  /** The frame asked for (0: none), and the timer that wakes the spin after a rest (0: none). */
  private frame = 0;
  private nap = 0;
  private stopped = false;
  private wasClose = false;
  private labelNodes: Array<{ label: Label; node: HTMLElement }> = [];
  /** The outline of the arrangement its outside labels keep clear of, worked out once an arrangement, and where it is on the screen. */
  private rim: { layout: Layout; points: Float32Array; seen: Float32Array } | null = null;
  private readonly nearNodes = new Map<number, HTMLImageElement>();
  private readonly pointers = new Map<number, [number, number]>();
  private moved = 0;
  private pinch = 0;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly unlisten: Array<() => void> = [];

  private readonly parts: CloudParts;
  private readonly data: CloudData;
  private readonly events: CloudEvents;

  constructor(parts: CloudParts, data: CloudData, events: CloudEvents, view: Arrangement) {
    this.parts = parts; this.data = data; this.events = events;
    const gl = parts.canvas.getContext("webgl", { antialias: true, alpha: false });
    if (!gl) throw new Error("this browser has no WebGL, which the Cloud is drawn with");
    this.gl = gl;
    this.n = data.input.taken.length;
    this.total = this.n + guideCount();
    this.view = view;
    this.resize();
    this.current = this.layout(view);

    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`the Cloud's shader did not compile: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`the Cloud's program did not link: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    for (const name of ["uMVP", "uT", "uTime", "uPx", "uSize", "uGrow", "uGround", "uInk", "uInkMix", "uGuideColor", "uLandColor", "uCoastColor", "uBorderColor", "uSeaColor", "uPlainColor", "uNoColours", "uGlowPass", "uGlow", "uCorner", "uPlain", "uGlobe", "uSolid", "uEye"]) this.uniforms[name] = gl.getUniformLocation(program, name);
    const buffer = (name: string, values: Float32Array, size: number): WebGLBuffer => {
      const made = gl.createBuffer()!, at = gl.getAttribLocation(program, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, made); gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
      return made;
    };
    const kinds = globeDots().kind, colours = new Float32Array(this.total * 3), tiles = new Float32Array(this.total), seeds = new Float32Array(this.total), guide = new Float32Array(this.total);
    const given = data.input.colours;
    for (let i = 0; i < this.n; i++) {
      // With colours switched off the shader draws every dot in the palette's plain colour (uNoColours).
      if (given) { colours[i * 3] = given[i * 3]! / 255; colours[i * 3 + 1] = given[i * 3 + 1]! / 255; colours[i * 3 + 2] = given[i * 3 + 2]! / 255; }
      tiles[i] = i;
    }
    // The guide dots that lie on one another in Rings and Colour (layouts.ts, SHAPE_DOTS) share a seed, so they sway as one dot there.
    for (let i = 0; i < this.total; i++) {
      const k = i < this.n ? i : this.n + ((i - this.n) % SHAPE_DOTS), x = Math.sin(k * 12.9898 + 13 * 78.233) * 43758.5453;
      seeds[i] = x - Math.floor(x); guide[i] = i >= this.n ? 1 + kinds[i - this.n]! : 0;
    }
    this.fromBuffer = buffer("aFrom", this.current.positions, 3);
    this.toBuffer = buffer("aTo", this.current.positions, 3);
    buffer("aColor", colours, 3); buffer("aTile", tiles, 1); buffer("aSeed", seeds, 1); buffer("aGuide", guide, 1);

    // Each atlas page a texture of its own, one pixel of the palette's plain colour until its picture arrives (nothing
    // is drawn before the palette is given, which paints it: setPalette).
    const samplers = gl.getUniformLocation(program, "uAtlas[0]");
    gl.uniform1iv(samplers, Array.from({ length: MOST_PAGES }, (_, i) => i));
    data.pages.slice(0, MOST_PAGES).forEach((address, page) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + page); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      this.waiting.set(page, texture);
      const image = new Image();
      image.onload = () => {
        if (this.stopped) return;
        this.waiting.delete(page);
        gl.activeTexture(gl.TEXTURE0 + page); gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        // A page is a power of two across, so it can be drawn smaller without shimmer.
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.wake();
      };
      image.src = address;
    });
    gl.enable(gl.DEPTH_TEST);

    this.listen();
    this.setLabels();
    this.rest(true);
    this.wake();
  }

  // ---- What the page asks of it ---------------------------------------------------------------------------------------

  /** Moves every particle to `view`'s arrangement. */
  show(view: Arrangement): void {
    const next = this.layout(view);
    if (next === this.current) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.fromBuffer); gl.bufferData(gl.ARRAY_BUFFER, this.current.positions, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.toBuffer); gl.bufferData(gl.ARRAY_BUFFER, next.positions, gl.DYNAMIC_DRAW);
    this.leaving = this.current; this.current = next; this.view = view; this.morph = 0; this.morphing = true;
    this.hover = -1; this.choose(-1); this.setLabels(); this.rest(false); this.wake();
  }

  /** What it draws with from now on: the skin's, as the look or the skin changes (cloudPalette). */
  setPalette(palette: CloudPalette): void {
    this.palette = palette;
    // The pages still waiting for their pictures are drawn in the new plain colour meanwhile.
    const { gl } = this, plain = new Uint8Array(palette.plain.map((v) => Math.round(v * 255)));
    for (const [page, texture] of this.waiting) {
      gl.activeTexture(gl.TEXTURE0 + page); gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, plain);
    }
    this.wake();
  }

  /** Closer (a factor under 1) or further. */
  zoomBy(factor: number): void {
    this.zoom(factor, this.width / 2, this.height / 2);
  }

  /** Back to the whole arrangement. */
  fit(): void {
    this.rest(false); this.wake();
  }

  /** Marks `slot` as the photo chosen (-1 for none), without telling the page, and brings it into view. */
  mark(slot: number): void {
    this.chosen = slot;
    if (slot >= 0) this.bring(slot);
    this.wake();
  }

  /** The photo the keyboard points at (-1 for none): ringed, brought into view, the slow spin resting while it is set. */
  point(slot: number): void {
    this.cursor = slot;
    if (slot >= 0) this.bring(slot);
    this.wake();
  }

  /** The photo drawn nearest the middle of the view, where the keyboard starts, or -1 when none is in sight. */
  middle(): number {
    return this.nearest(this.width / 2, this.height / 2, Infinity);
  }

  destroy(): void {
    this.stopped = true;
    cancelAnimationFrame(this.frame); clearTimeout(this.nap);
    for (const off of this.unlisten) off();
    this.parts.labels.replaceChildren(); this.parts.near.replaceChildren();
  }

  // ---- Arrangements and the camera ------------------------------------------------------------------------------------

  private layout(view: Arrangement): Layout {
    let made = this.made.get(view);
    if (!made) { made = LAYOUTS[view](this.data.input); this.made.set(view, made); }
    return made;
  }

  /** How far the particles are into the globe: 1 on it, 0 in another arrangement, between while they move. */
  private globeness(): number {
    const to = this.current.solid ? 1 : 0, from = this.morphing ? (this.leaving?.solid ? 1 : 0) : to, t = this.morph;
    return from + (to - from) * t * t * (3 - 2 * t);
  }

  /** Whether photo `i` is behind the globe, seen from the eye (as the shader hides it), so it cannot be chosen. */
  private hidden(i: number): boolean {
    const solid = this.current.solid;
    if (!solid || this.morphing) return false;
    const at = this.current.positions, e = this.eye, d = [at[i * 3]! - e[0], at[i * 3 + 1]! - e[1], at[i * 3 + 2]! - e[2]];
    const t = Math.min(1, Math.max(0, -(e[0] * d[0]! + e[1] * d[1]! + e[2] * d[2]!) / (d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 || 1e-6)));
    return t < 0.999 && Math.hypot(e[0] + d[0]! * t, e[1] + d[1]! * t, e[2] + d[2]! * t) < solid * 0.992;
  }

  private phone(): boolean {
    return matchMedia(PHONE).matches;
  }

  private restDistance(): number {
    const { fit } = this.current.camera, tall = (this.height / this.width) * 0.94;
    // The view's shorter side decides how far back the camera stands. Labels outside the arrangement are given room on
    // it, in pixels; with none, a phone's narrow view is given a little slack.
    const side = tall > 1 ? this.width : this.height, outside = this.current.labels.some((label) => label.outside);
    return (fit / Math.sin(FOV / 2)) * Math.max(1, tall) * (outside ? side / Math.max(1, side - 2 * LABEL_ROOM) : this.phone() ? 1.04 : 1);
  }

  private rest(snap: boolean): void {
    const c = this.current.camera, goal = this.goal;
    goal.yaw = c.yaw; goal.pitch = c.pitch; goal.dist = this.restDistance(); goal.target = [...c.target];
    // On a phone the page's words lie over the top of the picture, so the picture rests a little lower.
    if (this.phone()) goal.target[1]! += 0.03 * 2 * goal.dist * Math.tan(FOV / 2);
    if (snap) { this.cam.yaw = goal.yaw; this.cam.pitch = goal.pitch; this.cam.dist = goal.dist; this.cam.target = [...goal.target]; }
  }

  /**
   * Brings photo `i` into view, if it is not well in it now: the camera eases to look at it, from where it is (on the
   * globe, from above its place, so that the ball does not hide it). One photo projected: cheap however many there are.
   */
  private bring(i: number): void {
    const at = this.current.positions, x = at[i * 3]!, y = at[i * 3 + 1]!, z = at[i * 3 + 2]!;
    this.matrices();
    const p = this.project(x, y, z), mw = this.width * VIEW_MARGIN, mh = this.height * VIEW_MARGIN;
    const inView = p[2] >= 0.03 && !this.hidden(i) && p[0] >= mw && p[0] <= this.width - mw && p[1] >= mh && p[1] <= this.height - mh;
    this.touched = performance.now();
    if (inView) return;
    const { goal } = this;
    goal.target = [x, y, z];
    const out = Math.hypot(x, y, z);
    if (this.current.solid && out > 0) {
      // Turned the shortest way round to face it, whatever turns the spin has made.
      const yaw = Math.atan2(x, z);
      goal.yaw = yaw + Math.round((goal.yaw - yaw) / (Math.PI * 2)) * Math.PI * 2;
      goal.pitch = Math.min(1.5, Math.max(-1.5, Math.asin(y / out)));
    }
  }

  private matrices(): void {
    const { cam, mvp } = this, cp = Math.cos(cam.pitch), t = cam.target as [number, number, number];
    const eye = [t[0] + cam.dist * cp * Math.sin(cam.yaw), t[1] + cam.dist * Math.sin(cam.pitch), t[2] + cam.dist * cp * Math.cos(cam.yaw)] as const;
    this.eye = eye;
    let z = [eye[0] - t[0], eye[1] - t[1], eye[2] - t[2]]; const zl = Math.hypot(z[0]!, z[1]!, z[2]!); z = z.map((v) => v / zl);
    let x = [z[2]!, 0, -z[0]!]; const xl = Math.hypot(x[0]!, x[1]!, x[2]!) || 1; x = x.map((v) => v / xl);
    const y = [z[1]! * x[2]! - z[2]! * x[1]!, z[2]! * x[0]! - z[0]! * x[2]!, z[0]! * x[1]! - z[1]! * x[0]!];
    const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const V = [x[0]!, y[0]!, z[0]!, 0, x[1]!, y[1]!, z[1]!, 0, x[2]!, y[2]!, z[2]!, 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
    const f = 1 / Math.tan(FOV / 2), near = 0.02, far = 30, P = [f / (this.width / this.height), 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let sum = 0; for (let k = 0; k < 4; k++) sum += P[k * 4 + r]! * V[c * 4 + k]!; mvp[c * 4 + r] = sum; }
  }

  /** A point of the Cloud on the screen: x, y in CSS pixels, and how far it is (under 0.03 is behind the eye). */
  private project(x: number, y: number, z: number): [number, number, number] {
    const m = this.mvp, w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    return [(((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w) * 0.5 + 0.5) * this.width, (0.5 - ((m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) * 0.5) * this.height, w];
  }

  /** A particle's size on the screen (CSS pixels) at distance `w`. */
  private sizeAt(w: number): number {
    return (SIZE * (this.height / (2 * Math.tan(FOV / 2)))) / w;
  }

  private resize(): void {
    const { surface, canvas } = this.parts, dpr = Math.min(2, devicePixelRatio || 1);
    this.width = surface.clientWidth || 1; this.height = surface.clientHeight || 1;
    canvas.width = Math.round(this.width * dpr); canvas.height = Math.round(this.height * dpr);
    this.gl.viewport(0, 0, canvas.width, canvas.height);
  }

  // ---- Drawing ----------------------------------------------------------------------------------------------------------

  /** Asks for a frame, unless one is asked for already: something changed. */
  private wake(): void {
    if (this.stopped || this.frame) return;
    clearTimeout(this.nap); this.nap = 0;
    this.before = performance.now();
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  /** Whether the slow spin may turn the Cloud: an arrangement that spins, no photo chosen or pointed at, motion not stilled. */
  private mayspin(): boolean {
    return !this.calm && this.current.camera.spin !== 0 && this.chosen < 0 && this.cursor < 0;
  }

  private tick(now: number): void {
    this.frame = 0;
    // Nothing is drawn before the palette comes, which wakes it.
    if (this.stopped || !this.palette) return;
    const dt = Math.min(0.05, Math.max(0, now - this.before) / 1000); this.before = now; this.clock += dt;
    if (this.morphing) { this.morph = Math.min(1, this.morph + dt / (this.calm ? 0.01 : 1.7)); if (this.morph >= 1) this.morphing = false; }
    const spinning = this.mayspin() && !this.morphing && now - this.touched > SPIN_AFTER;
    if (spinning) this.goal.yaw += this.current.camera.spin * dt;
    const k = 1 - Math.pow(0.0016, dt), { cam, goal } = this;
    cam.yaw += (goal.yaw - cam.yaw) * k; cam.pitch += (goal.pitch - cam.pitch) * k; cam.dist += (goal.dist - cam.dist) * k;
    for (let c = 0; c < 3; c++) cam.target[c]! += (goal.target[c]! - cam.target[c]!) * k;
    // Near enough its goal, the camera is put there and rests.
    const near = SETTLED * goal.dist, settled = Math.abs(goal.yaw - cam.yaw) < SETTLED && Math.abs(goal.pitch - cam.pitch) < SETTLED && Math.abs(goal.dist - cam.dist) < near && cam.target.every((v, c) => Math.abs(goal.target[c]! - v) < near);
    if (settled) { cam.yaw = goal.yaw; cam.pitch = goal.pitch; cam.dist = goal.dist; cam.target = [...goal.target]; }
    this.draw();
    if (this.morphing || spinning || !settled) this.frame = requestAnimationFrame((next) => this.tick(next));
    // At rest: no frame, but a timer for the spin to begin once the Cloud has rested long enough.
    else if (this.mayspin()) this.nap = window.setTimeout(() => this.wake(), Math.max(0, this.touched + SPIN_AFTER - now) + 1);
  }

  private draw(): void {
    const { gl, uniforms: u, palette } = this;
    if (!palette) return;
    this.matrices();
    gl.clearColor(...palette.ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(u.uMVP!, false, this.mvp);
    gl.uniform1f(u.uT!, this.morph); gl.uniform1f(u.uTime!, this.calm ? 0 : this.clock); gl.uniform1f(u.uPx!, this.parts.canvas.height / (2 * Math.tan(FOV / 2))); gl.uniform1f(u.uSize!, SIZE);
    gl.uniform3f(u.uGround!, ...palette.ground); gl.uniform3f(u.uInk!, ...palette.ink); gl.uniform1f(u.uInkMix!, palette.inkMix); gl.uniform1f(u.uCorner!, palette.corner);
    gl.uniform3f(u.uPlainColor!, ...palette.plain); gl.uniform1f(u.uNoColours!, this.data.input.colours ? 0 : 1); gl.uniform1f(u.uPlain!, this.data.pages.length === 0 ? 1 : 0);
    gl.uniform3f(u.uGuideColor!, ...palette.guide);
    const globe = this.globeness(), solid = this.current.solid ?? this.leaving?.solid ?? 0;
    gl.uniform1f(u.uGlobe!, solid > 0 ? globe : 0); gl.uniform1f(u.uSolid!, solid); gl.uniform3f(u.uEye!, this.eye[0], this.eye[1], this.eye[2]);
    gl.uniform3f(u.uLandColor!, ...palette.land); gl.uniform3f(u.uCoastColor!, ...palette.coast); gl.uniform3f(u.uBorderColor!, ...palette.border); gl.uniform3f(u.uSeaColor!, ...palette.sea);
    if (palette.glow > 0) {
      // With a glow (the console's night), each dot has a soft one, drawn first and added up.
      gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform1f(u.uGlowPass!, 1); gl.uniform1f(u.uGlow!, palette.glow); gl.uniform1f(u.uGrow!, 3.4); gl.drawArrays(gl.POINTS, 0, this.total);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    gl.uniform1f(u.uGlowPass!, 0); gl.uniform1f(u.uGrow!, 1);
    gl.drawArrays(gl.POINTS, 0, this.total);
    this.placeLabels(); this.placeRing(); this.placeNear();
    const close = this.cam.dist < this.restDistance() * 0.5;
    if (close !== this.wasClose) { this.wasClose = close; this.events.close(close); }
  }

  // ---- Labels, the ring round a photo, and the small pictures close in -----------------------------------------------

  private setLabels(): void {
    const phone = this.phone();
    this.labelNodes = this.current.labels.filter((label) => !(phone && label.desk)).map((label) => {
      const node = document.createElement("span");
      node.className = [label.big && "big", label.halo && "halo", label.region && "region", label.end && "end"].filter(Boolean).join(" ");
      node.textContent = label.text;
      if (label.small) { const small = document.createElement("small"); small.textContent = label.small; node.append(small); }
      return { label, node };
    });
    this.parts.labels.replaceChildren(...this.labelNodes.map(({ node }) => node));
  }

  private placeLabels(): void {
    const fade = this.morphing ? Math.max(0, this.morph * 2.2 - 1.2) : 1;
    const middle = this.project(0, 0, 0), rim = this.labelNodes.some(({ label }) => label.outside) ? this.outlineSeen(middle) : null;
    for (const { label, node } of this.labelNodes) {
      const p = this.project(label.at[0], label.at[1], label.at[2]);
      const to = [this.eye[0] - label.at[0], this.eye[1] - label.at[1], this.eye[2] - label.at[2]], far = Math.hypot(to[0]!, to[1]!, to[2]!) || 1;
      const away = label.facing !== undefined && (to[0]! * label.facing[0] + to[1]! * label.facing[1] + to[2]! * label.facing[2]) / far < 0.12;
      let x = p[0], y = p[1];
      // A label outside the arrangement stands out along its line from the middle, past whatever is in its way.
      const dx = x - middle[0], dy = y - middle[1], out = Math.hypot(dx, dy);
      if (rim && label.outside && out > 0) {
        const clear = Math.max(out, clearOf(rim, middle[0], middle[1], dx / out, dy / out));
        x = middle[0] + (dx / out) * clear; y = middle[1] + (dy / out) * clear;
      }
      node.style.opacity = p[2] < 0.05 || away ? "0" : String(fade);
      node.style.transform = `translate(${label.end ? "-100%" : "-50%"}, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  /** The arrangement's outline on the screen now (outside.ts's few particles, an x and a y each); one behind the eye is put at the middle, in no label's way. */
  private outlineSeen(middle: readonly [number, number, number]): Float32Array {
    const layout = this.current;
    if (this.rim?.layout !== layout) { const points = outline(layout.positions); this.rim = { layout, points, seen: new Float32Array((points.length / 3) * 2) }; }
    const { points, seen } = this.rim;
    for (let k = 0, q = 0; k < points.length; k += 3, q += 2) {
      const p = this.project(points[k]!, points[k + 1]!, points[k + 2]!), behind = p[2] < 0.05;
      seen[q] = behind ? middle[0] : p[0]; seen[q + 1] = behind ? middle[1] : p[1];
    }
    return seen;
  }

  /** The ring round the photo chosen, else the one the keyboard points at, else the one under the pointer; and the keyboard's photo told to the page. */
  private placeRing(): void {
    const { ring } = this.parts, i = this.chosen >= 0 ? this.chosen : this.cursor >= 0 ? this.cursor : this.hover;
    const at = this.current.positions, p = i >= 0 && !this.morphing ? this.project(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!) : null;
    const seen = p !== null && p[2] > 0.03;
    if (!p) ring.style.display = "none";
    else {
      const size = Math.max(18, this.sizeAt(p[2]) + 8);
      ring.style.display = seen ? "block" : "none";
      ring.style.width = ring.style.height = `${size}px`; ring.style.margin = `${-size / 2}px 0 0 ${-size / 2}px`;
      ring.style.borderRadius = size > 30 ? "var(--photos-ring-corner)" : "var(--c-radius-round)";
      ring.style.transform = `translate(${p[0]}px, ${p[1]}px)`;
    }
    // The page notes the keyboard's photo where it is drawn, while it is in sight and no card is open; told only as it changes.
    const pointed = this.chosen < 0 && this.cursor >= 0 && seen && !this.hidden(this.cursor) ? this.cursor : -1;
    const told = pointed < 0 ? "-1" : `${pointed}@${Math.round(p![0])},${Math.round(p![1])}`;
    if (told !== this.toldPoint) { this.toldPoint = told; this.events.pointed(pointed, pointed < 0 ? 0 : p![0], pointed < 0 ? 0 : p![1]); }
  }

  /** The nearest few photos, once they are big enough on the screen, drawn over with their small pictures. */
  private placeNear(): void {
    const { near } = this.parts, at = this.current.positions, wanted = new Map<number, [number, number, number]>();
    if (!this.morphing && this.cam.dist < this.restDistance() * 0.35) {
      const found: Array<[number, number, number, number]> = [];
      for (let i = 0; i < this.n; i++) {
        const p = this.project(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!);
        if (p[2] < 0.03 || this.hidden(i)) continue;
        const size = this.sizeAt(p[2]);
        if (size < NEAR_FROM || p[0] < -size || p[0] > this.width + size || p[1] < -size || p[1] > this.height + size) continue;
        found.push([i, p[0], p[1], p[2]]);
      }
      // The nearest first: they are in front, and the eye is on them.
      found.sort((a, b) => a[3] - b[3]);
      for (const [i, x, y, w] of found.slice(0, MOST_NEAR)) wanted.set(i, [x, y, w]);
    }
    for (const [slot, node] of this.nearNodes) if (!wanted.has(slot)) { node.remove(); this.nearNodes.delete(slot); }
    for (const [slot, [x, y, w]] of wanted) {
      let node = this.nearNodes.get(slot);
      if (!node) {
        node = new Image();
        node.decoding = "async"; node.draggable = false; node.alt = "";
        node.src = this.data.thumb(slot);
        this.nearNodes.set(slot, node); near.append(node);
      }
      // As big as the particle's own rounded square (0.96 of its point, as the shader draws it).
      const size = Math.min(220, this.sizeAt(w)) * 0.96;
      node.style.width = node.style.height = `${size.toFixed(1)}px`;
      node.style.transform = `translate(${(x - size / 2).toFixed(1)}px, ${(y - size / 2).toFixed(1)}px)`;
      node.style.zIndex = String(Math.round(100000 / w));
    }
  }

  // ---- Choosing a photo -------------------------------------------------------------------------------------------------

  /** The photo at a point of the screen, the nearest one drawn there, or -1. */
  private pick(px: number, py: number): number {
    if (this.morphing) return -1;
    const at = this.current.positions, m = this.mvp;
    let best = -1, score = Infinity;
    for (let i = 0; i < this.n; i++) {
      const x = at[i * 3]!, y = at[i * 3 + 1]!, z = at[i * 3 + 2]!, w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
      if (w < 0.03 || this.hidden(i)) continue;
      const sx = (((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w) * 0.5 + 0.5) * this.width - px, sy = (0.5 - ((m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w) * 0.5) * this.height - py;
      const d2 = sx * sx + sy * sy, half = Math.max(7, Math.min(110, this.sizeAt(w) * 0.55));
      if (d2 > half * half) continue;
      const s = w + d2 * 2e-5;
      if (s < score) { score = s; best = i; }
    }
    return best;
  }

  /** The photo drawn nearest a point of the screen, within `reach` pixels of it, or -1: what closing in on an empty spot goes towards. */
  private nearest(px: number, py: number, reach: number): number {
    const at = this.current.positions;
    let best = -1, least = reach * reach;
    for (let i = 0; i < this.n; i++) {
      const p = this.project(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!);
      if (p[2] < 0.03 || this.hidden(i)) continue;
      const d2 = (p[0] - px) ** 2 + (p[1] - py) ** 2;
      if (d2 < least) { least = d2; best = i; }
    }
    return best;
  }

  private choose(slot: number): void {
    if (slot === this.chosen) return;
    this.chosen = slot;
    this.events.chosen(slot);
    this.wake();
  }

  private zoom(factor: number, px: number | null, py: number | null): void {
    const { goal } = this, was = goal.dist, rest = this.restDistance();
    goal.dist = Math.min(rest * 1.25, Math.max(0.07, goal.dist * factor));
    const closer = 1 - goal.dist / was, at = this.current.positions;
    if (closer > 0 && px !== null && py !== null) {
      // Closing in goes towards what is under the pointer, or the photo nearest it.
      const under = this.pick(px, py), i = under >= 0 ? under : this.nearest(px, py, 160);
      if (i >= 0) for (let c = 0; c < 3; c++) goal.target[c]! += (at[i * 3 + c]! - goal.target[c]!) * Math.min(1, closer * 1.6);
    } else if (closer < 0) {
      for (let c = 0; c < 3; c++) goal.target[c]! += (this.current.camera.target[c]! - goal.target[c]!) * Math.min(1, -closer * 0.9);
    }
    this.touched = performance.now();
    this.wake();
  }

  // ---- Hands ------------------------------------------------------------------------------------------------------------

  private listen(): void {
    const { canvas } = this.parts;
    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K | "resize", handler: (event: never) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.unlisten.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    const local = (event: PointerEvent | WheelEvent | MouseEvent): [number, number] => { const box = canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
    on(canvas, "pointerdown", (event: PointerEvent) => {
      // Held, so a drag that leaves the picture goes on; a pointer that cannot be held (one a test made) is followed all the same.
      try { canvas.setPointerCapture(event.pointerId); } catch { /* not a live pointer */ }
      this.pointers.set(event.pointerId, local(event)); this.moved = 0; this.pinch = 0; this.touched = performance.now();
    });
    on(canvas, "pointermove", (event: PointerEvent) => {
      const at = local(event), was = this.pointers.get(event.pointerId);
      if (!was) {
        if (event.pointerType === "mouse") {
          const was = this.hover;
          this.hover = this.pick(at[0], at[1]); this.events.hovered(this.chosen >= 0 ? -1 : this.hover, at[0], at[1]); canvas.style.cursor = this.hover >= 0 ? "pointer" : "";
          // Its ring moves to the photo under the pointer.
          if (this.hover !== was) this.wake();
        }
        return;
      }
      this.pointers.set(event.pointerId, at); this.touched = performance.now(); this.wake();
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()] as [[number, number], [number, number]], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (this.pinch) this.zoom(this.pinch / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        this.pinch = gap; this.moved = 99;
        return;
      }
      const dx = at[0] - was[0], dy = at[1] - was[1], { goal, cam } = this;
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (event.shiftKey) {
        // With shift held the Cloud slides under the hand, along the ground.
        const span = (2 * goal.dist * Math.tan(FOV / 2)) / this.height;
        goal.target[0]! -= dx * span * Math.cos(cam.yaw) + dy * span * Math.sin(cam.yaw); goal.target[2]! -= dy * span * Math.cos(cam.yaw) - dx * span * Math.sin(cam.yaw);
      } else {
        goal.yaw -= dx * 0.0055; goal.pitch = Math.min(1.5, Math.max(-1.5, goal.pitch + dy * 0.0055));
      }
    });
    const lift = (event: PointerEvent) => {
      const at = local(event);
      this.pointers.delete(event.pointerId); this.pinch = 0;
      if (this.moved < 6 && event.type === "pointerup") { const i = this.pick(at[0], at[1]); this.choose(i === this.chosen ? -1 : i); }
    };
    on(canvas, "pointerup", lift); on(canvas, "pointercancel", lift);
    on(canvas, "pointerleave", () => { this.hover = -1; this.events.hovered(-1, 0, 0); this.wake(); });
    on(canvas, "wheel", (event: WheelEvent) => { event.preventDefault(); const at = local(event); this.zoom(Math.exp(event.deltaY * (event.ctrlKey ? 0.012 : 0.0016)), at[0], at[1]); }, { passive: false });
    on(canvas, "dblclick", (event: MouseEvent) => { const at = local(event); this.zoom(0.4, at[0], at[1]); });
    on(window, "resize", () => { this.resize(); this.setLabels(); this.rest(false); this.wake(); });
  }
}
