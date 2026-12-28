import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface OcrTextLine {
  text: string;
  confidence: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OcrTextResult {
  text: string;
  lines: OcrTextLine[];
  imageWidth: number;
  imageHeight: number;
}

interface McTextOcrNative {
  recognizeText(uri: string): Promise<OcrTextResult>;
}

const nativeModule = requireOptionalNativeModule<McTextOcrNative>('McTextOcr');

/** True only when the bundled native OCR module is linked into this build. */
export function isNativeOcrAvailable(): boolean {
  return Platform.OS === 'android' && nativeModule != null;
}

/**
 * Runs offline on-device text recognition on a local photo URI.
 * Never sends images over the network and needs no internet.
 */
export async function recognizeProductNameText(imageUri: string): Promise<OcrTextResult> {
  if (!nativeModule) {
    throw new Error(
      Platform.OS === 'android'
        ? 'Text reading needs the updated Metro Care POS app. Please install the latest APK and try again.'
        : 'Text reading is available on Android devices in this version.'
    );
  }
  return nativeModule.recognizeText(imageUri);
}
