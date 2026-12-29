// A seam stylesheet as a browser has it, for a test to read what it draws (jsdom reads no sheet a component imports):
// the real file, over a made-up skin's motion tokens. Gives back what takes both off the page.

/** Each stylesheet of the seam's and the skin's, by its path from here: through Vite, as these tests run in real browsers too, where no file can be read. */
const SHEETS = import.meta.glob<string>(["../*.css", "../../skin/*.css"], { query: "?raw", import: "default", eager: true });

/** A stylesheet's text, by its path from viewer/ui/ (`links.css`, `../skin/console.tokens.css`). */
export function sheetText(name: string): string {
  const text = SHEETS[`../${name}`];
  if (!text) throw new Error(`viewer/ui/ has no stylesheet ${name}, or it came empty.`);
  return text;
}

const SKIN = ":root { --c-dur: 0.15s; --c-dur-settle: 0.3s; --c-dur-slide: 0.1s; --c-ease: ease; --c-ease-slide: ease-out; }";

export function seamSheet(name: string): () => void {
  const styles = [SKIN, sheetText(name)].map((text) => Object.assign(document.createElement("style"), { textContent: text }));
  document.head.append(...styles);
  return () => {
    for (const style of styles) style.remove();
  };
}
