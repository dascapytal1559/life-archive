// A tier's mark as particles (the captain's artistic direction for the archive's pages): its letters on a grid of dots,
// five across and seven down a letter, the dots of the letter lit and the rest faint, as a dot-matrix sign is. Every
// letter, digit, + and - has its dots; a tier written with anything else, or longer than three, has none, and the
// page writes it in plain type instead.

/** The dots of each character, a row of five a line, `#` lit. */
const GLYPHS: Readonly<Record<string, string>> = {
  A: ".###.|#...#|#...#|#####|#...#|#...#|#...#",
  B: "####.|#...#|#...#|####.|#...#|#...#|####.",
  C: ".###.|#...#|#....|#....|#....|#...#|.###.",
  D: "####.|#...#|#...#|#...#|#...#|#...#|####.",
  E: "#####|#....|#....|####.|#....|#....|#####",
  F: "#####|#....|#....|####.|#....|#....|#....",
  G: ".###.|#...#|#....|#.###|#...#|#...#|.####",
  H: "#...#|#...#|#...#|#####|#...#|#...#|#...#",
  I: ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
  J: "..###|...#.|...#.|...#.|...#.|#..#.|.##..",
  K: "#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#",
  L: "#....|#....|#....|#....|#....|#....|#####",
  M: "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#",
  N: "#...#|#...#|##..#|#.#.#|#..##|#...#|#...#",
  O: ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
  P: "####.|#...#|#...#|####.|#....|#....|#....",
  Q: ".###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#",
  R: "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
  S: ".####|#....|#....|.###.|....#|....#|####.",
  T: "#####|..#..|..#..|..#..|..#..|..#..|..#..",
  U: "#...#|#...#|#...#|#...#|#...#|#...#|.###.",
  V: "#...#|#...#|#...#|#...#|#...#|.#.#.|..#..",
  W: "#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.",
  X: "#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#",
  Y: "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..",
  Z: "#####|....#|...#.|..#..|.#...|#....|#####",
  "0": ".###.|#...#|#..##|#.#.#|##..#|#...#|.###.",
  "1": "..#..|.##..|..#..|..#..|..#..|..#..|.###.",
  "2": ".###.|#...#|....#|...#.|..#..|.#...|#####",
  "3": "#####|...#.|..#..|...#.|....#|#...#|.###.",
  "4": "...#.|..##.|.#.#.|#..#.|#####|...#.|...#.",
  "5": "#####|#....|####.|....#|....#|#...#|.###.",
  "6": "..##.|.#...|#....|####.|#...#|#...#|.###.",
  "7": "#####|....#|...#.|..#..|.#...|.#...|.#...",
  "8": ".###.|#...#|#...#|.###.|#...#|#...#|.###.",
  "9": ".###.|#...#|#...#|.####|....#|...#.|.##..",
  "+": ".....|..#..|..#..|#####|..#..|..#..|.....",
  "-": ".....|.....|.....|#####|.....|.....|.....",
};

/** A letter's width and height in dots, and the dots left empty between two letters. */
export const GLYPH_WIDTH = 5;
export const GLYPH_HEIGHT = 7;
const GAP = 1;

/** One dot of a mark: where it is, in dots from the top left, and whether it is lit. */
export interface Dot {
  x: number;
  y: number;
  lit: boolean;
}

/** A tier's mark as dots, and how many across and down; null for a tier with a character no letter has, or longer than three. */
export function dotsOf(tier: string): { dots: Dot[]; width: number; height: number } | null {
  const characters = [...tier.toUpperCase()];
  if (characters.length === 0 || characters.length > 3 || characters.some((character) => GLYPHS[character] === undefined)) return null;
  const dots: Dot[] = [];
  characters.forEach((character, at) => {
    GLYPHS[character]!.split("|").forEach((row, y) => [...row].forEach((cell, x) => dots.push({ x: at * (GLYPH_WIDTH + GAP) + x, y, lit: cell === "#" })));
  });
  return { dots, width: characters.length * GLYPH_WIDTH + (characters.length - 1) * GAP, height: GLYPH_HEIGHT };
}
