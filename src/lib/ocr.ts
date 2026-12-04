import { pageFromBoxes, type BoxedWord } from './ocrPage';
import type { SheetPage } from './parseJobs';

/** Small screenshot text reads far better enlarged. Capped so phones do not run out of canvas memory. */
const TARGET_WIDTH = 2400;
const MAX_SCALE = 3;
const MAX_PIXELS = 12_000_000;

async function enlarge(file: File): Promise<HTMLCanvasElement> {
  const img = await createImageBitmap(file);
  // A whole-number enlargement keeps letters crisp. Safari smooths an in-between size badly, and misread "1HT" that way.
  let k = Math.min(MAX_SCALE, Math.max(1, Math.round(TARGET_WIDTH / img.width)));
  k = Math.min(k, Math.sqrt(MAX_PIXELS / (img.width * img.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * k));
  canvas.height = Math.max(1, Math.round(img.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not open the screenshot.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return canvas;
}

/**
 * A screenshot of the email in dark mode (light text on black) reads unevenly: some
 * postcodes come out right only as they are, others only with the colours flipped.
 * Returns a flipped grey copy for a dark screenshot, or null for a light one.
 */
function flippedIfDark(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const { width: w, height: h } = canvas;
  const image = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, w, h);
  const px = image.data;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += 4 * 97) {
    sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    n++;
  }
  if (!n || sum / n >= 110) return null;
  for (let i = 0; i < px.length; i += 4) {
    const grey = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = 255 - grey;
  }
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  (out.getContext('2d') as CanvasRenderingContext2D).putImageData(image, 0, 0);
  return out;
}

type OcrLine = { words: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[] };
type OcrBlock = { paragraphs: { lines: OcrLine[] }[] };

/**
 * Reads the words off each screenshot, in the order given. The reading runs
 * on this device: the screenshots are not uploaded anywhere.
 */
export async function readScreenshots(files: File[], onProgress: (done: number, total: number) => void): Promise<SheetPage[]> {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    // Sparse mode finds text wherever it sits, which suits a table better than paragraph mode.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const pages: SheetPage[] = [];
    for (let i = 0; i < files.length; i++) {
      const canvas = await enlarge(files[i]);
      // A dark screenshot is read both flipped and as it is. The two reads go in as two pages
      // of the same sheet, so each job gets the postcodes found in either.
      const flipped = flippedIfDark(canvas);
      for (const c of flipped ? [flipped, canvas] : [canvas]) {
        const { data } = await worker.recognize(c, {}, { blocks: true });
        const words: BoxedWord[] = ((data.blocks ?? []) as OcrBlock[]).flatMap((b) =>
          b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, ...w.bbox })))),
        );
        pages.push(pageFromBoxes(words, c.width));
      }
      onProgress(i + 1, files.length);
    }
    return pages;
  } finally {
    await worker.terminate();
  }
}
