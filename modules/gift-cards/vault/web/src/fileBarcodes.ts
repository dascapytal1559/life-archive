import type { Attachment } from "./api.ts";
import type { Found } from "./barcodeChoice.ts";

/** The files a barcode can be read from: what the vault keeps (store.py's file_type) but unknown files. */
export const readable = (file: Attachment) => file.type === "application/pdf" || file.type.startsWith("image/");

// A PDF page is drawn at this many pixels per point: an A4 voucher's barcode a few centimetres wide then has bars
// several pixels thick, which zxing needs, while the page stays within what a phone's canvas allows.
const PDF_SCALE = 3;
// A photo is read at no more than this many pixels on its longer side, so a phone's camera picture does not fill memory.
const LONGEST = 3000;
// The quiet zone a scanner needs around a barcode, as a share of its longer side, added when it is cut out.
const MARGIN = 0.12;

const kept = new Map<string, Promise<Found[]>>();

/** Every barcode in one of a card's files, each cut from its page. Read once per page view; nothing leaves the page. */
export function fileBarcodes(file: Attachment, url: string): Promise<Found[]> {
  let reading = kept.get(file.sha256);
  if (reading === undefined) {
    reading = read(file, url);
    kept.set(file.sha256, reading);
    // A failed read is tried again the next time, not kept.
    reading.catch(() => kept.delete(file.sha256));
  }
  return reading;
}

async function read(file: Attachment, url: string): Promise<Found[]> {
  const reply = await fetch(url, { cache: "no-store" });
  if (!reply.ok) throw new Error(`The vault answered ${reply.status} for ${file.name}.`);
  const data = await reply.arrayBuffer();
  const pages = file.type === "application/pdf" ? await pdfPages(data) : [await picture(data, file.type)];
  const found: Found[] = [];
  for (const page of pages) found.push(...(await barcodesOn(page, file.name)));
  return found;
}

async function barcodesOn(page: HTMLCanvasElement, name: string): Promise<Found[]> {
  const { readBarcodes } = await zxing();
  const pixels = page.getContext("2d")!.getImageData(0, 0, page.width, page.height);
  const results = await readBarcodes(pixels, { tryHarder: true, maxNumberOfSymbols: 8 });
  return results.map((result) => {
    const corners = Object.values(result.position);
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    const box = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    return {
      file: name,
      format: result.format,
      text: result.text,
      contentType: result.contentType,
      isValid: result.isValid,
      image: cut(page, barsOnly(pixels, box)),
    };
  });
}

type Box = { left: number; top: number; right: number; bottom: number };

/** A linear barcode's whole bars: zxing's box for one is the few rows it read across them. The bars run up and down
 * from there as far as each row is the same pattern of dark and light; the printed digits under them are not. */
function barsOnly(pixels: ImageData, box: Box): Box {
  const width = box.right - box.left;
  if (width <= 0 || box.bottom - box.top > width / 2) return box;
  const dark = (x: number, y: number) => {
    const at = (y * pixels.width + x) * 4;
    return pixels.data[at] * 0.3 + pixels.data[at + 1] * 0.59 + pixels.data[at + 2] * 0.11 < 128;
  };
  const middle = Math.round((box.top + box.bottom) / 2);
  const same = (y: number) => {
    let matching = 0;
    for (let x = box.left; x <= box.right; x++) if (dark(x, y) === dark(x, middle)) matching++;
    return matching / (width + 1) >= 0.9;
  };
  let top = middle;
  while (top > 0 && same(top - 1)) top--;
  let bottom = middle;
  while (bottom < pixels.height - 1 && same(bottom + 1)) bottom++;
  return { ...box, top, bottom };
}

/** The barcode alone, on white with its quiet zone around it: what a scanner pointed at the screen reads. Only the
 * box is copied, so nothing printed beside it is cut in half at the edge. */
function cut(page: HTMLCanvasElement, box: Box): string {
  const width = Math.ceil(box.right - box.left) + 1;
  const height = Math.ceil(box.bottom - box.top) + 1;
  const margin = Math.ceil(Math.max(width, height) * MARGIN);
  const out = document.createElement("canvas");
  out.width = width + 2 * margin;
  out.height = height + 2 * margin;
  const draw = out.getContext("2d")!;
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, out.width, out.height);
  draw.drawImage(page, Math.floor(box.left), Math.floor(box.top), width, height, margin, margin, width, height);
  return out.toDataURL("image/png");
}

async function picture(data: ArrayBuffer, type: string): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(new Blob([data], { type }));
  const shrink = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = blank(Math.round(bitmap.width * shrink), Math.round(bitmap.height * shrink));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

async function pdfPages(data: ArrayBuffer): Promise<HTMLCanvasElement[]> {
  const pdfjs = await import("pdfjs-dist");
  const { default: worker } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  // Its own WebAssembly (JPEG 2000, colour profiles) would be fetched from an address the vault does not serve; the
  // script it falls back on draws the same.
  const loading = pdfjs.getDocument({ data, useWasm: false, enableXfa: false });
  try {
    const pdf = await loading.promise;
    const pages: HTMLCanvasElement[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: PDF_SCALE });
      const canvas = blank(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas, viewport }).promise;
      pages.push(canvas);
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}

/** A canvas painted white: a PDF's page is transparent where nothing is drawn, which zxing would read as black. */
function blank(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext("2d", { willReadFrequently: true })!;
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, width, height);
  return canvas;
}

let ready: Promise<typeof import("zxing-wasm/reader")> | undefined;

/** zxing, its WebAssembly served by the vault itself: by default it would fetch it from a CDN, which the vault's
 * Content-Security-Policy refuses and which would tell an outside server when a card is looked at. */
function zxing() {
  ready ??= Promise.all([import("zxing-wasm/reader"), import("zxing-wasm/reader/zxing_reader.wasm?url")]).then(
    ([reader, { default: wasm }]) => {
      reader.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm : prefix + path) } });
      return reader;
    },
  );
  return ready;
}
