// Direct phone camera barcode scanning using Expo's native ML Kit / DataScanner scanner.
// Requests permission only when the cashier taps Scan.
import { BarcodeType, Camera, CameraView } from 'expo-camera';

const BARCODE_TYPES: BarcodeType[] = [
  'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'codabar', 'qr',
];

function friendlyScanError(e: unknown): Error {
  const raw = e instanceof Error ? e.message : (typeof e === 'string' ? e : JSON.stringify(e || {}));
  const msg = String(raw || '').toLowerCase();
  if (msg.includes('permission')) return new Error('Camera permission was denied. Open phone Settings and allow Camera for Metro Care POS, then try again.');
  if (msg.includes('google play') || msg.includes('ml kit') || msg.includes('barcode scanner is not available') || msg.includes('unavailable')) {
    return new Error('This phone cannot open the built-in barcode scanner (Google Play Services/ML Kit missing). Update Google Play Services and try again.');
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
        const code = String(event?.data || '').trim();
        if (code) finish(code);
      });
      try {
        CameraView.launchScanner({ barcodeTypes: BARCODE_TYPES } as any)
          .then(() => finish(null))
          .catch((e: unknown) => {
            const err = friendlyScanError(e);
            if (err.message === 'CANCELLED') finish(null);
            else finish(null, err);
          });
      } catch (e) {
        const err = friendlyScanError(e);
        if (err.message === 'CANCELLED') finish(null);
        else finish(null, err);
      }
    });
  } catch (e) {
    const err = friendlyScanError(e);
    if (err.message === 'CANCELLED') return null;
    throw err;
  }
}
