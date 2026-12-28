// Live camera barcode scanner with automatic low-light torch (flashlight).
// Uses Expo Camera's on-device ML Kit barcode analyzer and the Android ambient
// light sensor; a visible torch button lets the cashier override at any time.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import { LightSensor } from 'expo-sensors';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { BARCODE_TYPES } from '../lib/barcodeScanner';
import { createDecodeFilter } from '../lib/barcodeProtocol';

// Ambient light thresholds in lux (with hysteresis to prevent flicker).
const DARK_LUX = 50;
const BRIGHT_LUX = 140;
// null = automatic; true/false = cashier manually chose for this app session.
let manualTorchPref: boolean | null = null;
export function getManualTorchPref(): boolean | null { return manualTorchPref; }
export function setManualTorchPref(v: boolean | null): void { manualTorchPref = v; }

export default function CameraScannerModal({ visible, onScan, onClose, continuous = false }: {
  visible: boolean;
  onScan: (code: string) => void;
  onClose: () => void;
  /** Keep the camera open for repeated scans (fast product entry). */
  continuous?: boolean;
}) {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [lowLight, setLowLight] = useState(false);
  const decodeFilter = useRef(createDecodeFilter());

  useEffect(() => {
    if (!visible) return;
    decodeFilter.current.reset();
    Camera.getCameraPermissionsAsync()
      .then((p) => setGranted(p.granted))
      .catch(() => setGranted(false));
  }, [visible]);

  // Auto torch in darkness / dim light. Starts ON in auto mode so scanning works
  // even on phones without a light sensor; the light sensor turns it off in daylight.
  useEffect(() => {
    if (!visible || !granted) return;
    let alive = true;
    let isLow = true;
    let subscription: { remove(): void } | null = null;

    if (manualTorchPref != null) {
      setTorchOn(manualTorchPref);
    } else {
      setTorchOn(true);
      setLowLight(true);
    }

    const applyLight = (lux: number) => {
      if (!Number.isFinite(lux)) return;
      if (lux < DARK_LUX) isLow = true;
      else if (lux > BRIGHT_LUX) isLow = false;
      if (!alive || manualTorchPref != null) return;
      setLowLight(isLow);
      setTorchOn(isLow);
    };

    LightSensor.isAvailableAsync()
      .then((available) => {
        if (!available || !alive) return;
        LightSensor.setUpdateInterval(400);
        subscription = LightSensor.addListener(({ illuminance }) => applyLight(Number(illuminance)));
      })
      .catch(() => { /* sensor optional; torch button still works */ });

    return () => {
      alive = false;
      try { subscription?.remove(); } catch { /* ignore */ }
    };
  }, [visible, granted]);

  const toggleTorch = () => {
    const next = !torchOn;
    manualTorchPref = next;
    setTorchOn(next);
  };

  const requestPermission = async () => {
    try {
      const p = await Camera.requestCameraPermissionsAsync();
      setGranted(p.granted);
    } catch {
      setGranted(false);
    }
  };

  const handleScan = ({ data }: { data?: string }) => {
    // International barcode rules: GTIN check digit + duplicate-read suppression.
    const code = decodeFilter.current.accept(data);
    if (!code) return;
    onScan(code);
    // Single-scan mode closes after one code; batch/entry mode keeps scanning.
    if (!continuous) onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torchOn}
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={handleScan}
          />
        ) : (
          <View style={styles.center}>
            {granted === null ? (
              <ActivityIndicator size="large" color="#fff" />
            ) : (
              <>
                <Ionicons name="camera-outline" size={56} color="#fff" />
                <Text style={styles.message}>
                  Camera permission is needed to scan barcodes. Please allow camera access.
                </Text>
                <Pressable style={styles.action} onPress={requestPermission}>
                  <Text style={styles.actionText}>Allow camera</Text>
                </Pressable>
              </>
            )}
          </View>
        )}

        <View style={styles.overlay} pointerEvents="box-none">
          <Pressable style={styles.close} onPress={onClose}>
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <Pressable
            style={[styles.torch, torchOn && styles.torchActive]}
            onPress={toggleTorch}
            accessibilityLabel={torchOn ? 'Turn torch off' : 'Turn torch on'}
          >
            <Ionicons name={torchOn ? 'flashlight' : 'flashlight-outline'} size={18} color={torchOn ? '#0b1728' : '#fff'} />
            <Text style={[styles.torchText, torchOn && styles.torchTextActive]}>{torchOn ? 'Light on' : 'Light off'}</Text>
          </Pressable>
          <View style={styles.frame} />
          <Text style={styles.hint}>
            {continuous
              ? (lowLight && torchOn ? 'Low light: torch on — scan barcode after barcode' : 'Keep scanning — camera stays on')
              : (lowLight && torchOn ? 'Low light: torch is on - point at barcode' : 'Point your camera at a product barcode')}
          </Text>
          {continuous ? (
            <Pressable style={styles.done} onPress={onClose}>
              <Ionicons name="checkmark" size={18} color="#fff" />
              <Text style={styles.doneText}>Done scanning</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050b18' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 16 },
  message: { color: '#fff', fontSize: 15, textAlign: 'center', lineHeight: 22, maxWidth: 300 },
  action: { backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 22, paddingVertical: 12 },
  actionText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  close: {
    position: 'absolute', top: 44, left: 16, width: 42, height: 42, borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center',
  },
  torch: {
    position: 'absolute', top: 44, right: 16, height: 42, borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center', gap: 6,
  },
  torchActive: { backgroundColor: '#fbbf24' },
  torchText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  torchTextActive: { color: '#0b1728' },
  frame: {
    width: 270, height: 150, borderRadius: 16, borderWidth: 2, borderColor: '#38bdf8',
    backgroundColor: 'rgba(56,189,248,0.06)',
  },
  hint: {
    position: 'absolute', bottom: 90, color: '#fff', fontSize: 14, fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20,
  },
  done: {
    position: 'absolute', bottom: 30, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.primary, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 24,
  },
  doneText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
