// Offline product-name OCR for product labels (Tesseract.js served 100% locally from /tesseract).
// Separate from ocrLookup.ts so barcode-identifier OCR (codes-only whitelist + CDN) is untouched.
// Never sends images or barcodes over the network and never looks up names online.

export interface OcrProgress {
  status: string;
  progress: number;
}

type NameWorker = {
  setParameters: (p: Record<string, string>) => Promise<unknown>;
  recognize: (
    image: HTMLCanvasElement,
    options?: Record<string, unknown>,
    output?: { text?: boolean; confidence?: boolean }
  ) => Promise<{ data?: { text?: string; confidence?: number } }>;
  terminate: () => Promise<unknown>;
};

let workerPromise: Promise<NameWorker> | null = null;
let progressListener: ((p: OcrProgress) => void) | null = null;
let busyCount = 0;

function getWorker(): Promise<NameWorker> {
  if (!workerPromise) {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    workerPromise = import('tesseract.js')
      .then(async (mod) => {
        const w = await mod.createWorker('eng', 1, {
          workerPath: `${base}/tesseract/worker.min.js`,
          corePath: `${base}/tesseract`,
          langPath: `${base}/tesseract`,
          gzip: false,
          workerBlobURL: false,
          logger: (m: { status?: string; progress?: number }) => {
            if (progressListener && typeof m?.progress === 'number') {
              progressListener({ status: String(m.status || 'Reading text'), progress: m.progress });
            }
          },
        } as any);
        await w.setParameters({
          // Clear any codes-only whitelist: product names need full alphabet & punctuation.
          tessedit_char_whitelist: '',
          tessedit_pageseg_mode: mod.PSM.SPARSE_TEXT, // sparse text: finds names among barcodes/prices
          preserve_interword_spaces: '1',
        });
        return w as unknown as NameWorker;
      })
      .catch((err) => {
        workerPromise = null;
        throw err;
      });
  }
  return workerPromise;
}

export async function releaseProductNameOcrWorker(): Promise<void> {
  const p = workerPromise;
  workerPromise = null;
  if (p) {
    try { await (await p).terminate(); } catch { /* ignore */ }
  }
}

/**
 * Draw source onto a canvas and normalize contrast/grayscale so light text on dark
 * packaging (and dark text on light packaging) is legible to Tesseract.
 */
export function prepareLabelCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxSide = 1600,
): HTMLCanvasElement {
  const sw = source instanceof HTMLVideoElement ? source.videoWidth : source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const sh = source instanceof HTMLVideoElement ? source.videoHeight : source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!sw || !sh) throw new Error('The photo has no image data. Please take another photo.');

  const scale = Math.min(1, maxSide / Math.max(sw, sh), Math.max(1, 900 / Math.min(sw, sh)));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not supported in this browser.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const hist = new Uint32Array(256);
  const n = w * h;
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = g;
    hist[g]++;
  }
  // Percentile stretch (2% .. 98%) to handle glare / dim shop lighting.
  const lowCut = n * 0.02;
  const highCut = n * 0.98;
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lowCut) { lo = v; break; } }
  acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= highCut) { hi = v; break; } }
  if (hi - lo < 40) { lo = 0; hi = 255; }
  const range = hi - lo;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round(((d[i] - lo) * 255) / range)));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const cleanLine = (raw: string) =>
  raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function isBarcodeOrSkuLike(t: string): boolean {
  // Long digit runs (barcodes) or explicit SKU codes like MC-261228-0042.
  if (/\d{8,}/.test(t.replace(/[\s-]/g, ''))) return true;
  if (/^mc[-\s]?\d{4,}/i.test(t)) return true;
  return false;
}

export function isProductNameLine(raw: string): boolean {
  const t = cleanLine(raw).replace(/^[\s|_~®©™*•·:;.,\-–—]+|[\s|_~®©™*•·:;.,\-–—]+$/g, '').trim();
  if (t.length < 2 || t.length > 90) return false;
  if (/^(https?:\/\/|www\.)/i.test(t)) return false;
  if (isBarcodeOrSkuLike(t)) return false;
  // Must contain at least two consecutive letters (rejects pure prices, dates, weights).
  if (!/[A-Za-z]{2}/.test(t)) return false;
  // Drop lines dominated by digits/symbols (e.g. "UGX 5,000/=", "12/2026", "1x24 500ml 900").
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  const digits = (t.match(/[0-9]/g) || []).length;
  if (letters < 2 || digits > letters * 1.2) return false;
  // Reject pure batch/expiry/mfg lines.
  if (/^\s*(batch|lot|exp|expiry|expires?|mfg|mfd|man)\b/i.test(t) && digits >= 2) return false;
  return true;
}

export function tidyCandidate(raw: string): string {
  return cleanLine(raw)
    .replace(/^[\s|_~®©™*•·:;.,\-–—]+/, '')
    .replace(/[\s|_~®©™*•·:;]+$/g, '')
    .trim();
}

function scoreCandidate(t: string): number {
  const words = t.split(/\s+/).filter(Boolean);
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  const digits = (t.match(/[0-9]/g) || []).length;
  let score = letters + Math.min(words.length, 6) * 5 - digits * 3;
  // All-caps brand/product names and title-case names tend to be the real label name.
  if (/^[A-Z][A-Za-z'&-]*(\s+[A-Za-z0-9'&%-]+){0,5}$/.test(t)) score += 8;
  if (words.length === 1 && t.length > 18) score -= 6;
  return score;
}

function extractCandidatesFromText(text: string, seen: Set<string>, out: string[]): void {
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const t = tidyCandidate(rawLine);
    if (!isProductNameLine(t)) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
}

/**
 * Recognize printed product name candidates on this device (offline once assets load).
 * Returns candidates ordered most-likely first (top-ranked line first, then alternatives).
 */
export async function recognizeProductNameCandidates(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  onProgress?: (p: OcrProgress) => void,
): Promise<{ best: string; candidates: string[] }> {
  busyCount++;
  progressListener = onProgress || null;
  try {
    const canvas = prepareLabelCanvas(source);
    const worker = await getWorker();
    const seen = new Set<string>();
    const found: string[] = [];

    onProgress?.({ status: 'Reading label text...', progress: 0.1 });
    await worker.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
    const first = await worker.recognize(canvas, {}, { text: true });
    extractCandidatesFromText(first.data?.text || '', seen, found);

    // Second pass in uniform-block mode catches multi-word names grouped on a label
    // when sparse-text mode only found fragments.
    if (found.length < 2 || (found[0] && found[0].split(/\s+/).length === 1)) {
      onProgress?.({ status: 'Checking full name lines...', progress: 0.55 });
      await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
      const second = await worker.recognize(canvas, {}, { text: true });
      extractCandidatesFromText(second.data?.text || '', seen, found);
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
    }

    if (!found.length) {
      return { best: '', candidates: [] };
    }

    const ranked = [...found].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    return { best: ranked[0], candidates: found.slice(0, 12) };
  } finally {
    busyCount--;
    if (busyCount <= 0) {
      busyCount = 0;
      progressListener = null;
    }
  }
}
