// Direct phone camera barcode scanning using Expo's native ML Kit / DataScanner scanner.
// Requests permission only when the cashier taps Scan Product.
import { BarcodeType, Camera, CameraView } from 'expo-camera';

const BARCODE_TYPES: BarcodeType[] = [
  'ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14', 'codabar', 'qr',
];

/**
 * Opens the native full-screen barcode scanner and resolves with the decoded code,
 * or null when the user cancels without scanning. Throws a friendly error when
 * camera permission is denied or the device cannot scan barcodes.
 */
export async function scanBarcode(): Promise<string | null> {
  let perm = await Camera.getCameraPermissionsAsync();
  if (!perm.granted) perm = await Camera.requestCameraPermissionsAsync();
  if (!perm.granted) throw new Error('Camera permission was denied. Enable it in phone settings to scan barcodes.');
  if (!CameraView.isModernBarcodeScannerAvailable) {
    throw new Error('Barcode scanning needs a device with Google Play Services (Android) or iOS 16+.');
  }

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const finish = (value: string | null, err?: Error) => {
      if (settled) return;
      settled = true;
      sub.remove();
      if (err) reject(err); else resolve(value);
    };
    const sub = CameraView.onModernBarcodeScanned((event) => {
      const code = (event.data || '').trim();
      finish(code || null);
    });
    CameraView.launchScanner({ barcodeTypes: BARCODE_TYPES })
      .then(() => finish(null))
      .catch((e) => finish(null, e instanceof Error ? e : new Error(String(e))));
  });
}
