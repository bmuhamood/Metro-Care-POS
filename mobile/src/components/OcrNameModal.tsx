// Offline product-name OCR modal (Android bundled ML Kit, no internet, no online lookup).
// Point camera at the product's printed name -> Read name -> tap line(s) or edit -> Use Name.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, ActivityIndicator, TextInput, ScrollView, StyleSheet, Image as RNImage } from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import { LightSensor } from 'expo-sensors';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { getManualTorchPref, setManualTorchPref } from './CameraScannerModal';
import { isNativeOcrAvailable, recognizeProductNameText, OcrTextLine } from '../../modules/mc-text-ocr';

const DARK_LUX = 50;
const BRIGHT_LUX = 140;

type PickedLine = { key: string; text: string; top: number; left: number };

function cleanLine(raw: string): string {
  return String(raw || '').replace(/\s+/g, ' ').trim();
}

/** Lines that plausibly contain a product name (not barcode digits, prices, or batch dates). */
function isNameCandidate(raw: string): boolean {
  const t = cleanLine(raw);
  if (t.length < 2 || t.length > 90) return false;
  if (/^(https?:\/\/|www\.)/i.test(t)) return false;
  if (!/[A-Za-z]{2}/.test(t)) return false;
  if (/\d{8,}/.test(t.replace(/[\s-]/g, ''))) return false;
  if (/^mc[-\s]?\d{4,}/i.test(t)) return false;
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  const digits = (t.match(/[0-9]/g) || []).length;
  if (digits > letters * 1.2) return false;
  if (/^(batch|lot|exp|expiry|expires?|mfg|mfd)\b/i.test(t) && digits >= 2) return false;
  return true;
}

function scoreNameCandidate(raw: string): number {
  const t = cleanLine(raw);
  const words = t.split(/\s+/).filter(Boolean);
  const letters = (t.match(/[A-Za-z]/g) || []).length;
  const digits = (t.match(/[0-9]/g) || []).length;
  let score = letters + Math.min(words.length, 6) * 5 - digits * 3;
  if (/^[A-Z][A-Za-z'&-]*(\s+[A-Za-z0-9'&%-]+){0,5}$/.test(t)) score += 8;
  if (words.length === 1 && t.length > 18) score -= 6;
  return score;
}

const getLocalImageSize = (uri: string): Promise<{ width: number; height: number } | null> =>
  new Promise((resolve) => {
    RNImage.getSize(uri, (width, height) => resolve({ width, height }), () => resolve(null));
  });

/** Crop live camera photos to the green guide box so prices/barcodes outside it are ignored. */
async function cropToGuideBox(uri: string): Promise<string> {
  try {
    const size = await getLocalImageSize(uri);
    if (!size || !size.width || !size.height) return uri;
    const w = Math.round(size.width * 0.90);
    const h = Math.round(size.height * 0.50);
    const originX = Math.round(size.width * 0.05);
    const originY = Math.round(size.height * 0.24);
    const ctx = ImageManipulator.manipulate(uri);
    ctx.crop({ originX, originY, width: w, height: h });
    if (w > 1600) ctx.resize({ width: 1400 });
    const rendered = await ctx.renderAsync();
    try {
      const saved = await rendered.saveAsync({ compress: 0.92, format: SaveFormat.JPEG });
      return saved.uri || uri;
    } finally {
      try { rendered.release(); } catch { /* ignore */ }
    }
  } catch {
    return uri;
  }
}

function joinLines(lines: PickedLine[]): string {
  return [...lines]
    .sort((a, b) => (Math.abs(a.top - b.top) > 24 ? a.top - b.top : a.left - b.left))
    .map((l) => l.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function OcrNameModal({ visible, onPick, onClose, currentName = '' }: {
  visible: boolean;
  onPick: (name: string) => void;
  onClose: () => void;
  currentName?: string;
}) {
  const camRef = useRef<CameraView | null>(null);
  const [granted, setGranted] = useState<boolean | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const nativeOk = isNativeOcrAvailable();

  useEffect(() => {
    if (!visible) return;
    setLines([]);
    setSelectedKeys([]);
    setDraft(currentName || '');
    setError('');
    setConfirmOverwrite(false);
    Camera.getCameraPermissionsAsync()
      .then((p) => setGranted(p.granted))
      .catch(() => setGranted(false));
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Low-light torch (auto + manual override), shared with barcode scanner.
  useEffect(() => {
    if (!visible || !granted) return;
    let alive = true;
    let isLow = true;
    let sub: { remove(): void } | null = null;
    const pref = getManualTorchPref();
    if (pref != null) setTorchOn(pref);
    else { setTorchOn(true); setLowSafe(true); }

    function setLowSafe(v: boolean) { if (alive) isLow = v; }

    const applyLight = (lux: number) => {
      if (!Number.isFinite(lux)) return;
      if (lux < DARK_LUX) isLow = true;
      else if (lux > BRIGHT_LUX) isLow = false;
      if (!alive || getManualTorchPref() != null) return;
      setTorchOn(isLow);
    };

    LightSensor.isAvailableAsync()
      .then((available) => {
        if (!available || !alive) return;
        LightSensor.setUpdateInterval(400);
        sub = LightSensor.addListener(({ illuminance }) => applyLight(Number(illuminance)));
      })
      .catch(() => {});

    return () => {
      alive = false;
      try { sub?.remove(); } catch { /* ignore */ }
    };
  }, [visible, granted]);

  const toggleTorch = () => {
    const next = !torchOn;
    setManualTorchPref(next);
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

  const processImage = async (uri: string, cropToGuide = false) => {
    setBusy(true);
    setError('');
    setConfirmOverwrite(false);
    try {
      if (!nativeOk) {
        setError('Camera text reading needs the updated Metro Care POS app. Please install the latest APK, or type the name below.');
        return;
      }
      const ocrUri = cropToGuide ? await cropToGuideBox(uri) : uri;
      const res = await recognizeProductNameText(ocrUri);
      const rawLines = Array.isArray(res.lines) ? res.lines : [];
      const seen = new Set<string>();
      const candidates: PickedLine[] = [];
      rawLines.forEach((l: OcrTextLine, idx: number) => {
        const t = cleanLine(l.text);
        if (!isNameCandidate(t)) return;
        const key = `${t}-${l.top}-${l.left}-${idx}`;
        if (seen.has(key)) return;
        seen.add(key);
        candidates.push({ key, text: t, top: Number(l.top || 0), left: Number(l.left || 0) });
      });
      candidates.sort((a, b) => (Math.abs(a.top - b.top) > 24 ? a.top - b.top : a.left - b.left));
      setLines(candidates);
      if (candidates.length > 0) {
        const best = [...candidates].sort((a, b) => scoreNameCandidate(b.text) - scoreNameCandidate(a.text))[0];
        setSelectedKeys([best.key]);
        setDraft(best.text);
      } else {
        setSelectedKeys([]);
        setDraft('');
        setError('No clear name text was read. Move closer, hold steady in good light, and tap "Read name" again.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read text from the photo. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const takeAndRead = async () => {
    if (busy) return;
    try {
      const cam = camRef.current;
      if (!cam) { setError('Camera is still starting. Please try again in a moment.'); return; }
      const photo = await cam.takePictureAsync({ quality: 0.9, exif: false });
      if (photo?.uri) await processImage(photo.uri, true);
      else setError('Could not take the photo. Please try again.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not take the photo. Please try again.');
    }
  };

  const pickFromGallery = async () => {
    if (busy) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.95 });
      if (!res.canceled && res.assets[0]?.uri) await processImage(res.assets[0].uri);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the image.');
    }
  };

  const toggleLine = (l: PickedLine) => {
    setConfirmOverwrite(false);
    setSelectedKeys((keys) => {
      const nextKeys = keys.includes(l.key) ? keys.filter((k) => k !== l.key) : [...keys, l.key];
      const chosen = lines.filter((x) => nextKeys.includes(x.key));
      setDraft(joinLines(chosen));
      return nextKeys;
    });
  };

  const handleUse = () => {
    const value = draft.trim();
    if (!value) { setError('Please choose or type a product name first.'); return; }
    if (currentName.trim() && currentName.trim() !== value && !confirmOverwrite) {
      setConfirmOverwrite(true);
      return;
    }
    onPick(value);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#0b1524' }}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Read product name (offline)</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close name reader">
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
          <View style={{ height: 300, backgroundColor: '#000', overflow: 'hidden' }}>
            {granted ? (
              <CameraView ref={camRef} style={StyleSheet.absoluteFill} facing="back" enableTorch={torchOn} />
            ) : (
              <View style={styles.center}>
                {granted === null ? (
                  <ActivityIndicator size="large" color="#fff" />
                ) : (
                  <>
                    <Text style={{ color: '#fff', textAlign: 'center', marginHorizontal: 20, marginBottom: 12 }}>
                      Camera permission is needed to read the product name.
                    </Text>
                    <Pressable style={styles.smallBtn} onPress={requestPermission}>
                      <Text style={styles.smallBtnText}>Allow camera</Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View style={styles.guideBox} />
            </View>
            <View style={styles.torchRow}>
              <Pressable onPress={toggleTorch} style={[styles.chipBtn, { backgroundColor: torchOn ? colors.warning : 'rgba(15,31,51,0.75)' }]}>
                <Ionicons name={torchOn ? 'flash' : 'flash-off'} size={16} color="#fff" />
                <Text style={styles.chipBtnText}>{torchOn ? 'Torch on' : 'Torch off'}</Text>
              </Pressable>
            </View>
          </View>

          <View style={{ padding: 14 }}>
            <Text style={{ color: '#cbd5e1', fontSize: 12, marginBottom: 10 }}>
              Point the camera straight at the printed product name inside the box, then tap Read name. Works offline — nothing is sent online.
            </Text>
            {!nativeOk ? (
              <View style={{ backgroundColor: '#78350f', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                <Text style={{ color: '#fef3c7', fontSize: 12, fontWeight: '600' }}>
                  This build does not include the camera text reader yet. Install the latest Metro Care POS APK to use it. You can still type the name below.
                </Text>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={takeAndRead}
                disabled={busy || !granted}
                style={[styles.primaryBtn, { flex: 1, opacity: busy || !granted ? 0.6 : 1 }]}
              >
                {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="text" size={18} color="#fff" />}
                <Text style={styles.primaryBtnText}>{busy ? 'Reading...' : 'Read name'}</Text>
              </Pressable>
              <Pressable onPress={pickFromGallery} disabled={busy} style={[styles.secondaryBtn, { opacity: busy ? 0.6 : 1 }]}>
                <Ionicons name="image-outline" size={18} color="#e2e8f0" />
              </Pressable>
            </View>

            {error ? (
              <View style={{ backgroundColor: '#450a0a', borderColor: '#f87171', borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 10 }}>
                <Text style={{ color: '#fecaca', fontSize: 12, fontWeight: '600' }}>{error}</Text>
              </View>
            ) : null}

            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13, marginTop: 16, marginBottom: 6 }}>Name to use</Text>
            <TextInput
              value={draft}
              onChangeText={(v) => { setDraft(v); setConfirmOverwrite(false); }}
              placeholder="Product name appears here"
              placeholderTextColor="#64748b"
              style={styles.nameInput}
            />

            {lines.length > 1 ? (
              <>
                <Text style={{ color: '#94a3b8', fontSize: 11, marginTop: 12, marginBottom: 6 }}>
                  Or tap lines below to build a multi-line name (tap again to remove):
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {lines.map((l) => {
                    const active = selectedKeys.includes(l.key);
                    return (
                      <Pressable
                        key={l.key}
                        onPress={() => toggleLine(l)}
                        style={{
                          backgroundColor: active ? colors.primary : '#1e293b',
                          borderColor: active ? '#60a5fa' : '#334155',
                          borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8,
                          flexDirection: 'row', alignItems: 'center',
                        }}
                      >
                        {active ? <Ionicons name="checkmark" size={14} color="#fff" style={{ marginRight: 4 }} /> : null}
                        <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>{l.text}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {confirmOverwrite ? (
              <View style={{ backgroundColor: '#78350f', borderRadius: 10, padding: 12, marginTop: 14 }}>
                <Text style={{ color: '#fef3c7', fontWeight: '700', fontSize: 13 }}>
                  Replace current name "{currentName}" with "{draft.trim()}"?
                </Text>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <Pressable onPress={handleUse} style={[styles.primaryBtn, { flex: 1, paddingVertical: 10 }]}>
                    <Text style={styles.primaryBtnText}>Yes, replace</Text>
                  </Pressable>
                  <Pressable onPress={() => setConfirmOverwrite(false)} style={[styles.secondaryBtn, { paddingHorizontal: 16 }]}>
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <Pressable onPress={handleUse} style={[styles.primaryBtn, { marginTop: 16, backgroundColor: colors.primary }]}>
              <Ionicons name="checkmark-circle" size={20} color="#fff" />
              <Text style={styles.primaryBtnText}>Use this name</Text>
            </Pressable>
            <Pressable onPress={onClose} style={{ alignItems: 'center', paddingVertical: 14 }}>
              <Text style={{ color: '#94a3b8', fontWeight: '600' }}>Cancel</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingTop: 44, paddingBottom: 12, backgroundColor: colors.primary,
  },
  headerTitle: { color: '#fff', fontWeight: '800', fontSize: 17 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  guideBox: {
    position: 'absolute', left: '5%', right: '5%', top: '24%', height: '50%',
    borderWidth: 2, borderColor: '#34d399', borderRadius: 12,
  },
  torchRow: { position: 'absolute', right: 12, bottom: 12 },
  chipBtn: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 },
  chipBtnText: { color: '#fff', fontWeight: '700', fontSize: 12, marginLeft: 6 },
  smallBtn: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  smallBtnText: { color: '#fff', fontWeight: '700' },
  primaryBtn: {
    backgroundColor: '#059669', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: '#1e293b', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  nameInput: {
    backgroundColor: '#fff', color: '#0f1f33', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
    fontSize: 15, fontWeight: '600', borderWidth: 1, borderColor: '#cbd5e1',
  },
});
