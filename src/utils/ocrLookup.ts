// Secondary OCR fallback for printed product identifiers when no barcode is present.
// Only exact matches against known product identifiers are accepted, so batch/expiry/
// manufacturing numbers are never mistaken for product codes. Barcode decoding always runs first.

type OcrWorker = {
  setParameters: (p: Record<string, any>) => Promise<any>;
  recognize: (image: any, options?: any, output?: any) => Promise<{ data?: { text?: string } }>;
  terminate: () => Promise<any>;
};

let workerPromise: Promise<OcrWorker> | null = null;
let active = false;

const normalize = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    workerPromise = import('tesseract.js')
      .then((mod) => mod.createWorker('eng', 1, {
        workerPath: `${base}/tesseract/worker.min.js`,
        corePath: `${base}/tesseract`,
        langPath: `${base}/tesseract`,
        gzip: false,
        workerBlobURL: false,
      } as any))
      .then((w) => {
        (w as any).setParameters({
          tessedit_pageseg_mode: '11', // sparse text
          tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ- ',
          preserve_interword_spaces: '1',
        }).catch(() => {});
        return w as unknown as OcrWorker;
      })
      .catch((e) => {
        workerPromise = null;
        throw e;
      });
  }
  return workerPromise;
}

/** Free the OCR worker when the scanner closes. */
export async function releaseOcrWorker(): Promise<void> {
  const p = workerPromise;
  workerPromise = null;
  if (p) {
    try { (await p).terminate(); } catch { /* ignore */ }
  }
}

const isDateLike = (token: string) =>
  /^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(token)
  || /^(0[1-9]|[12]\d|3[01])[/-](0[1-9]|1[0-2])[/-](19|20)?\d{2}$/.test(token);

/**
 * Try to read a printed product code from a live camera frame.
 * Returns a known identifier only when OCR output matches an existing product identifier.
 */
export async function recognizePrintedIdentifier(
  source: HTMLCanvasElement | HTMLVideoElement,
  knownIdentifiers: Map<string, string>,
): Promise<string | null> {
  if (active || !knownIdentifiers.size) return null;
  active = true;
  try {
    // Downscale + boost contrast for reliable OCR on packaging text.
    const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!w || !h) return null;
    const scale = Math.min(1, 900 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.filter = 'grayscale(1) contrast(1.5) brightness(1.15)';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    ctx.filter = 'none';

    const worker = await getWorker();
    const { data } = await worker.recognize(canvas);
    const text = String(data?.text || '');
    if (!text) return null;

    // Ignore text near batch / expiry / manufacturing labels or date-like numbers.
    const cleaned = text.replace(/\b(MFG|MFD|MFG\.?\s*DATE|MANUFACTURING|EXP|EXPIRY|EXPIRE|BATCH|BATCH\s*NO|LOT|LOT\s*NO)\b[:.\s-]*[0-9A-Z/-]+/gi, ' ');
    const tokens = cleaned.split(/[^A-Za-z0-9]+/).filter(Boolean);
    for (const raw of tokens) {
      const key = normalize(raw);
      if (key.length < 5 || isDateLike(key)) continue;
      const match = knownIdentifiers.get(key);
      if (match) return match;
    }
    // Also try whole-line matches (e.g. spaced SKUs like "MC 261224 0001").
    for (const line of cleaned.split(/\r?\n/)) {
      const key = normalize(line);
      if (key.length >= 5 && !isDateLike(key)) {
        const match = knownIdentifiers.get(key);
        if (match) return match;
      }
    }
    return null;
  } catch (e) {
    console.warn('[ocrLookup]', e);
    return null;
  } finally {
    active = false;
  }
}
