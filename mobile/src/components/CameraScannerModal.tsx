// Fallback live camera scanner for phones where Google's built-in Code Scanner
// is unavailable. Uses Expo Camera's on-device ML Kit barcode analyzer instead.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { BARCODE_TYPES } from '../lib/barcodeScanner';
import { createDecodeFilter } from '../lib/barcodeProtocol';

export default function CameraScannerModal({ visible, onScan, onClose }: {
  visible: boolean;
  onScan: (code: string) => void;
  onClose: () => void;
}) {
  const [granted, setGranted] = useState<boolean | null>(null);
  const decodeFilter = useRef(createDecodeFilter());

  useEffect(() => {
    if (!visible) return;
    decodeFilter.current.reset();
    Camera.getCameraPermissionsAsync()
      .then((p) => setGranted(p.granted))
      .catch(() => setGranted(false));
  }, [visible]);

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
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        {granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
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
          <View style={styles.frame} />
          <Text style={styles.hint}>Point your camera at a product barcode</Text>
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
  frame: {
    width: 270, height: 150, borderRadius: 16, borderWidth: 2, borderColor: '#38bdf8',
    backgroundColor: 'rgba(56,189,248,0.06)',
  },
  hint: {
    position: 'absolute', bottom: 60, color: '#fff', fontSize: 14, fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20,
  },
});
