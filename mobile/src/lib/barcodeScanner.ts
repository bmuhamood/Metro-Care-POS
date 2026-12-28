// Direct phone camera barcode scanning using Expo's native ML Kit / DataScanner scanner.
// Requests permission only when the cashier taps Scan.
import { BarcodeType, Camera, CameraView } from 'expo-camera';
import { isValidBarcodeDecode, normalizeBarcode } from './barcodeProtocol';

export const BARCODE_TYPES: BarcodeType[] = [
  'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr',
];

let fallbackScanner: (() => Promise<string | null>) | null = null;
let batchScanner: ((onCode: (code: string) => void, onClose: () => void) => void) | null = null;

/** Register an in-app camera scanner used when the OS Google Code Scanner is unavailable. */
export function registerScannerFallback(fn: (() => Promise<string | null>) | null) {
  fallbackScanner = fn;
}

/**
 * Register the continuous camera scanner used for fast product entry.
 * Unlike single-scan, it stays open and reports every scanned barcode.
 */
export function registerBatchScanner(
  fn: ((onCode: (code: string) => void, onClose: () => void) => void) | null,
) {
  batchScanner = fn;
}

/** Opens the camera for repeated scans (product entry). Scanning works without internet. */
export async function startBatchScan(
  onCode: (code: string) => void,
  onClose: () => void,
): Promise<void> {
  if (!batchScanner) {
    throw new Error('The camera scanner is not ready yet. Please try again.');
  }
  await Camera.requestCameraPermissionsAsync().then((perm) => {
    if (!perm.granted) {
      throw new Error('Camera permission is needed to scan barcodes. Allow it in phone Settings.');
    }
  });
  batchScanner(onCode, onClose);
}

function isMissingModuleError(e: unknown): boolean {
  const msg = String(e instanceof Error ? e.message : e || '').toLowerCase();
  return msg.includes('google play') || msg.includes('ml kit') || msg.includes('barcode scanner is not available')
    || msg.includes('barcode scanning failed') || msg.includes('scanning failed')
    || msg.includes('unavailable') || msg.includes('module not found') || msg.includes('not supported');
}

function friendlyScanError(e: unknown): Error {
  const raw = e instanceof Error ? e.message : (typeof e === 'string' ? e : JSON.stringify(e || {}));
  const msg = String(raw || '').toLowerCase();
  if (msg.includes('permission')) return new Error('Camera permission was denied. Open phone Settings and allow Camera for Metro Care POS, then try again.');
  if (msg.includes('google play') || msg.includes('ml kit') || msg.includes('barcode scanner is not available') || msg.includes('unavailable') || msg.includes('scanning failed')) {
    return new Error('The built-in Google barcode scanner is unavailable on this phone. Update Google Play Services, or use the in-app camera scanner.');
  }
  if (msg.includes('cancel')) return new Error('CANCELLED');
  return new Error(raw && raw !== '{}' && raw !== '[object Object]' ? raw : 'Could not open the camera scanner. Please allow camera permission and try again.');
}

/**
 * Opens the native full-screen barcode scanner and resolves with the decoded code,
 * or null when the user cancels without scanning.
 */
export async function scanBarcode(): Promise<string | null> {
  try {
    let perm = await Camera.getCameraPermissionsAsync();
    if (!perm.granted) perm = await Camera.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera permission was denied. Open phone Settings and allow Camera for Metro Care POS, then try again.');

    // Prefer the bundled ML Kit camera scanner: it does not depend on the
    // Google Play Services "Code Scanner" module, which commonly fails with
    // "Barcode scanning failed" on phones where that module is missing/blocked.
    if (fallbackScanner) return fallbackScanner();

    const available = (CameraView as any).isModernBarcodeScannerAvailable;
    if (available === false) {
      throw new Error('This phone cannot open the built-in barcode scanner (Google Play Services/ML Kit missing). Update Google Play Services and try again.');
    }

    return await new Promise<string | null>((resolve, reject) => {
      let settled = false;
      const finish = (value: string | null, err?: Error) => {
        if (settled) return;
        settled = true;
        try { sub.remove(); } catch {}
        if (err) reject(err); else resolve(value);
      };
      const sub = CameraView.onModernBarcodeScanned((event: any) => {
        const code = normalizeBarcode(event?.data);
        if (code && isValidBarcodeDecode(code)) finish(code);
      });
      try {
        CameraView.launchScanner({ barcodeTypes: BARCODE_TYPES } as any)
          .then(() => finish(null))
          .catch((e: unknown) => {
            const err = friendlyScanError(e);
            if (err.message === 'CANCELLED') finish(null);
            else if (fallbackScanner && isMissingModuleError(e)) {
              settled = true;
              try { sub.remove(); } catch {}
              fallbackScanner().then(resolve, reject);
            } else finish(null, err);
          });
      } catch (e) {
        const err = friendlyScanError(e);
        if (err.message === 'CANCELLED') finish(null);
        else if (fallbackScanner && isMissingModuleError(e)) {
          settled = true;
          try { sub.remove(); } catch {}
          fallbackScanner().then(resolve, reject);
        } else finish(null, err);
      }
    });
  } catch (e) {
    const err = friendlyScanError(e);
    if (err.message === 'CANCELLED') return null;
    throw err;
  }
}
