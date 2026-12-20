// Reads ticket barcodes from a phone's camera. Works in every browser.
// The reader is only fetched when somebody scans, as it is about 1 MB.
import { isTicketCode } from './ticket-code';

let reader: Promise<typeof import('zxing-wasm/reader')> | undefined;

/** Fetches the reader, so that the first scan is quick. */
export function prepareReader() {
  reader ??= import('zxing-wasm/reader').then(async (zxing) => {
    const wasm = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;
    await zxing.prepareZXingModule({ overrides: { locateFile: () => wasm }, fireImmediately: true });
    return zxing;
  });
  reader.catch(() => (reader = undefined)); // try again next time
  return reader;
}

let canvas: HTMLCanvasElement | undefined; // kept, as phones have little memory for these

/** The ticket number in a picture, made smaller and turned, or null if there is none to be read. */
async function read(picture: CanvasImageSource, width: number, height: number, longest: number, degrees: number) {
  const size = Math.min(1, longest / Math.max(width, height));
  const wide = width * size, high = height * size;
  const turn = (degrees * Math.PI) / 180;
  const across = Math.abs(Math.cos(turn)), down = Math.abs(Math.sin(turn));
  const { readBarcodes } = await prepareReader();
  canvas ??= document.createElement('canvas');
  canvas.width = Math.round(wide * across + high * down);
  canvas.height = Math.round(wide * down + high * across);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(turn);
  ctx.drawImage(picture, -wide / 2, -high / 2, wide, high);
  const found = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
    formats: ['Code128'], tryHarder: true, maxNumberOfSymbols: 4,
  });
  return found.find((barcode) => barcode.isValid && isTicketCode(barcode.text))?.text ?? null;
}

// Longest side in pixels, and how far to turn the picture. Phone photos are huge, and a barcode on a screen often
// reads better when made smaller. A long barcode can only be read when it lies nearly straight.
const TRIES = [[2000, 0], [1200, 0], [2000, 20], [2000, -20], [2000, 40], [2000, -40], [700, 0]];

/** Reads a photo, which may be crooked. */
export async function readPhoto(photo: Blob) {
  const bitmap = await createImageBitmap(photo);
  try {
    for (const [longest, degrees] of TRIES) {
      const code = await read(bitmap, bitmap.width, bitmap.height, longest, degrees);
      if (code) return code;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

const LIVE = [[1280, 0], [1920, 0], [1280, 20], [700, 0], [1280, -20]];

/** Reads live video. Each look is one quick try, and `turn` counts them so that every look tries something else. */
export function readFrame(video: HTMLVideoElement, turn: number) {
  const [longest, degrees] = LIVE[turn % LIVE.length];
  return read(video, video.videoWidth, video.videoHeight, longest, degrees);
}
