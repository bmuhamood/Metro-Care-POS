import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserCodeReader, BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, CameraOff, Flashlight, Keyboard, ScanLine, X } from 'lucide-react';
import { recognizePrintedIdentifier, releaseOcrWorker } from '../../utils/ocrLookup';
import { ANY_CODE_COOLDOWN_MS, SAME_CODE_COOLDOWN_MS, isValidBarcodeDecode, normalizeBarcode } from '../../utils/barcodeProtocol';

const FORMATS_1D = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
];

const FAST_HINTS = new Map<DecodeHintType, any>([
  [DecodeHintType.POSSIBLE_FORMATS, FORMATS_1D],
  [DecodeHintType.TRY_HARDER, false],
]);

const HARD_HINTS = new Map<DecodeHintType, any>([
  [DecodeHintType.POSSIBLE_FORMATS, FORMATS_1D],
  [DecodeHintType.TRY_HARDER, true],
]);

// Cycle every frame so sideways/upside-down codes are found within ~4 frames (~70 ms).
const ROTATIONS = [0, 90, 180, 270] as const;
const LOW_LIGHT_THRESHOLD = 62; // average luma 0..255
const OCR_DELAY_MS = 2200;
const OCR_INTERVAL_MS = 2800;

interface Props {
  onDetected: (barcode: string) => void;
  onClose: () => void;
  /** Known barcodes/SKUs/product names used only by the secondary OCR fallback. */
  knownIdentifiers?: Map<string, string>;
  /** Keep camera open for rapid product entry (reports every scanned code). */
  continuous?: boolean;
  /** Live feedback shown inside the scanner (e.g. "Already saved: ..." during continuous entry). */
  notice?: string;
}

interface LowLightCapabilities {
  torch?: boolean;
  fillLightMode?: string[];
  focusMode?: string[];
}

/**
 * Single-scan camera scanner (same behavior as mobile): opens, decodes one valid barcode,
 * then closes. Includes low-light torch (auto + manual), GTIN check-digit validation,
 * and duplicate-read suppression.
 */
export const BarcodeScannerModal: React.FC<Props> = ({
  onDetected,
  onClose,
  knownIdentifiers,
  continuous = false,
  notice,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fastReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const hardReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastReadRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const lastSuccessAtRef = useRef(0);
  const startedAtRef = useRef(0);
  const lastOcrAtRef = useRef(0);
  const ocrBusyRef = useRef(false);
  const frameIndexRef = useRef(0);
  const lastFrameTimeRef = useRef(-1);
  const lastBrightnessAtRef = useRef(0);
  const lowLightRef = useRef(false);
  const torchUserPrefRef = useRef<boolean | null>(null); // null = automatic
  const torchActiveRef = useRef(false);
  const capsRef = useRef<LowLightCapabilities>({});
  const acceptedRef = useRef(false); // single-scan: first valid code wins
  const activeRef = useRef(true);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const knownRef = useRef(knownIdentifiers);
  const continuousRef = useRef(continuous);
  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;
  knownRef.current = knownIdentifiers;
  continuousRef.current = continuous;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [lowLight, setLowLight] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Starting camera...');
  const [manualValue, setManualValue] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((t) => {
      try { t.stop(); } catch { /* ignore */ }
    });
    if (videoRef.current) {
      try { videoRef.current.srcObject = null; } catch { /* ignore */ }
    }
    torchActiveRef.current = false;
    setTorchOn(false);
    setHasTorch(false);
  }, []);

  const acceptCode = useCallback((value: string) => {
    const code = normalizeBarcode(value);
    if (!code || !activeRef.current || acceptedRef.current) return;
    if (!isValidBarcodeDecode(code)) return; // reject corrupted GTIN reads
    const now = Date.now();
    // Duplicate-read suppression (one presentation = one action).
    if (code === lastReadRef.current.value && now - lastReadRef.current.at < SAME_CODE_COOLDOWN_MS) return;
    if (now - lastSuccessAtRef.current < ANY_CODE_COOLDOWN_MS) return;
    lastReadRef.current = { value: code, at: now };
    lastSuccessAtRef.current = now;
    if (continuousRef.current) {
      // Fast product entry: report the code and keep the camera running.
      onDetectedRef.current(code);
      return;
    }
    acceptedRef.current = true; // single-scan: close after first valid decode
    activeRef.current = false;
    stopCamera();
    void releaseOcrWorker();
    onDetectedRef.current(code);
    onCloseRef.current();
  }, [stopCamera]);

  const applyTorch = useCallback(async (on: boolean): Promise<boolean> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !capsRef.current.torch) return false;
    const attempts: any[] = [
      { advanced: [{ torch: on, fillLightMode: on ? 'flash' : 'off' }] },
      { advanced: [{ torch: on }] },
      { torch: on },
    ];
    for (const constraint of attempts) {
      try {
        await track.applyConstraints(constraint);
        torchActiveRef.current = on;
        setTorchOn(on);
        return true;
      } catch { /* try next form */ }
    }
    return false;
  }, []);

  const buildConstraints = (preferredId?: string, advanced = true): MediaStreamConstraints => {
    const video: MediaTrackConstraints = preferredId
      ? { deviceId: { exact: preferredId } }
      : { facingMode: { ideal: 'environment' } };
    Object.assign(video, {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 60 },
    });
    if (advanced) {
      video.advanced = [{ focusMode: 'continuous' } as any, { exposureMode: 'continuous' } as any];
    }
    return { audio: false, video };
  };

  const startCamera = useCallback(async (preferredId?: string) => {
    stopCamera();
    acceptedRef.current = false;
    activeRef.current = true;
    setError('');
    setStatus('Starting camera…');
    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      setError('Camera access requires HTTPS. You can still type or scan with a USB barcode reader below.');
      setStatus('Camera unavailable');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support camera access. Use manual barcode entry below.');
      setStatus('Camera unavailable');
      return;
    }

    let stream: MediaStream | null = null;
    const constraintSets = [
      buildConstraints(preferredId, true),
      buildConstraints(preferredId, false),
      { audio: false, video: preferredId ? { deviceId: { exact: preferredId } } : { facingMode: 'environment' } },
    ];
    let lastErr: any = null;
    for (const constraints of constraintSets) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (e: any) {
        lastErr = e;
        if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError' || e?.name === 'NotFoundError') break;
      }
    }
    if (!stream) {
      const name = lastErr?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError('Camera permission was denied. Allow camera access in your browser settings, or type the barcode below.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError('No camera was found. Connect a webcam or type the barcode below.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setError('The camera is already in use by another app or tab. Close it and try again.');
      } else {
        setError(`Could not start the camera: ${lastErr?.message || 'unknown error'}. Use manual entry below.`);
      }
      setStatus('Camera unavailable');
      return;
    }

    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    const caps = (track?.getCapabilities?.() || {}) as LowLightCapabilities;
    capsRef.current = caps;
    setHasTorch(!!caps.torch);
    torchUserPrefRef.current = null;
    // Continuous autofocus.
    if (track) {
      for (const af of [{ advanced: [{ focusMode: 'continuous' }] }, { focusMode: 'continuous' }] as any[]) {
        try { await track.applyConstraints(af); break; } catch { /* try next */ }
      }
    }

    try {
      const all = await BrowserMultiFormatReader.listVideoInputDevices().catch(() => [] as MediaDeviceInfo[]);
      setDevices(all);
      const activeDevice = all.find((d) => d.deviceId === track?.getSettings?.().deviceId);
      const rear = all.find((d) => /back|rear|environment/i.test(d.label || ''));
      setDeviceId(preferredId || activeDevice?.deviceId || rear?.deviceId || all[0]?.deviceId || '');
    } catch { /* device enumeration optional */ }

    const video = videoRef.current;
    if (!video) { stopCamera(); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay handled by muted/playsInline */ }

    if (!fastReaderRef.current) fastReaderRef.current = new BrowserMultiFormatReader(FAST_HINTS);
    if (!hardReaderRef.current) hardReaderRef.current = new BrowserMultiFormatReader(HARD_HINTS);

    const upright = document.createElement('canvas');
    const rotated = document.createElement('canvas');
    const brightnessCanvas = document.createElement('canvas');
    brightnessCanvas.width = 24;
    brightnessCanvas.height = 18;
    const brightnessCtx = brightnessCanvas.getContext('2d', { willReadFrequently: true });

    startedAtRef.current = Date.now();
    lastOcrAtRef.current = Date.now();
    lastBrightnessAtRef.current = 0;
    lastFrameTimeRef.current = -1;
    frameIndexRef.current = 0;
    lowLightRef.current = false;
    setLowLight(false);
    setStatus('Point the camera at a barcode…');

    const drawFrame = (rotation: number, enhance: boolean): HTMLCanvasElement => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.min(1, 960 / Math.max(vw, vh));
      const sw = Math.max(1, Math.round(vw * scale));
      const sh = Math.max(1, Math.round(vh * scale));
      const swap = rotation === 90 || rotation === 270;
      const target = swap ? rotated : upright;
      const w = swap ? sh : sw;
      const h = swap ? sw : sh;
      if (target.width !== w || target.height !== h) {
        target.width = w;
        target.height = h;
      }
      const ctx = target.getContext('2d', { willReadFrequently: true });
      if (!ctx) return target;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      if (enhance) ctx.filter = 'grayscale(1) brightness(1.4) contrast(1.4)';
      ctx.drawImage(video, -sw / 2, -sh / 2, sw, sh);
      ctx.restore();
      return target;
    };

    const measureBrightness = () => {
      if (!brightnessCtx || !video.videoWidth) return;
      brightnessCtx.drawImage(video, 0, 0, brightnessCanvas.width, brightnessCanvas.height);
      const { data } = brightnessCtx.getImageData(0, 0, brightnessCanvas.width, brightnessCanvas.height);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      const avg = sum / (data.length / 4);
      const dark = avg < LOW_LIGHT_THRESHOLD;
      if (dark !== lowLightRef.current) {
        lowLightRef.current = dark;
        setLowLight(dark);
      }
      // Auto-enable torch when dark, unless user explicitly switched it off.
      if (caps.torch && torchUserPrefRef.current !== false) {
        if (dark && !torchActiveRef.current) {
          applyTorch(true).then((ok) => {
            if (ok) setStatus('Low light — flashlight turned on automatically');
          });
        } else if (!dark && torchActiveRef.current && torchUserPrefRef.current === null) {
          applyTorch(false);
        }
      }
    };

    const loop = () => {
      if (!activeRef.current || !streamRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      if (video.readyState < 2 || video.videoWidth === 0) return;
      if (video.currentTime === lastFrameTimeRef.current) return;
      lastFrameTimeRef.current = video.currentTime;

      const now = Date.now();
      if (now - lastBrightnessAtRef.current > 450) {
        lastBrightnessAtRef.current = now;
        measureBrightness();
      }

      const frame = frameIndexRef.current++;
      const rotation = ROTATIONS[frame % ROTATIONS.length];
      const canvas = drawFrame(rotation, lowLightRef.current && !torchActiveRef.current);
      try {
        const bitmap = BrowserCodeReader.createBinaryBitmapFromCanvas(canvas);
        let result: { getText: () => string } | null = null;
        try {
          result = fastReaderRef.current?.decodeBitmap(bitmap) || null;
        } catch { /* not found this frame */ }
        if (!result && frame % 3 === 0) {
          try {
            result = hardReaderRef.current?.decodeBitmap(bitmap) || null;
          } catch { /* not found */ }
        }
        if (result) {
          acceptCode(result.getText());
          if (!continuousRef.current) return; // single-scan stops; batch keeps scanning
        }
      } catch { /* decoding errors are expected per frame */ }

      // Secondary OCR fallback (only after barcode decoding fails repeatedly),
      // matched against known product identifiers.
      const known = knownRef.current;
      if (
        known && known.size > 0 && !ocrBusyRef.current
        && now - startedAtRef.current > OCR_DELAY_MS
        && now - lastOcrAtRef.current > OCR_INTERVAL_MS
        && now - lastSuccessAtRef.current > OCR_INTERVAL_MS
      ) {
        lastOcrAtRef.current = now;
        ocrBusyRef.current = true;
        const frameCanvas = drawFrame(0, lowLightRef.current && !torchActiveRef.current);
        recognizePrintedIdentifier(frameCanvas, known)
          .then((code) => { if (code) acceptCode(code); })
          .catch(() => {})
          .finally(() => { ocrBusyRef.current = false; });
      }
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [acceptCode, applyTorch, stopCamera]);

  useEffect(() => {
    activeRef.current = true;
    startCamera();
    return () => {
      activeRef.current = false;
      stopCamera();
      void releaseOcrWorker();
    };
  }, [startCamera, stopCamera]);

  const toggleTorch = async () => {
    const next = !torchOn;
    torchUserPrefRef.current = next;
    const ok = await applyTorch(next);
    if (ok) setStatus(next ? 'Flashlight on' : 'Flashlight off');
  };

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const value = manualValue.trim();
    if (!value) return;
    acceptCode(value);
    setManualValue('');
  };

  return (
    <div className="fixed inset-0 bg-black/75 z-[70] flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Scan product barcode">
      <div className="bg-slate-900 text-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-700">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
          <div className="flex items-center gap-2 font-semibold">
            <ScanLine size={18} className="text-emerald-400" />
            Scan Product
          </div>
          <button onClick={onClose} aria-label="Close scanner" className="p-2 rounded-lg hover:bg-slate-800">
            <X size={20} />
          </button>
        </div>

        <div className="relative bg-black aspect-[4/3] flex items-center justify-center overflow-hidden">
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
          {!error && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-[78%] h-[42%] border-2 border-emerald-400 rounded-xl shadow-[0_0_0_999px_rgba(0,0,0,0.45)]" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-6 text-center gap-2">
              <CameraOff size={28} className="text-amber-400" />
              <p className="text-sm text-amber-200">{error}</p>
            </div>
          )}
          {lowLight && !torchOn && !error && (
            <div className="absolute bottom-2 left-2 px-2 py-1 rounded bg-amber-500/90 text-slate-900 text-[11px] font-semibold">
              Low light — torch available
            </div>
          )}
        </div>

        <div className="px-4 py-3 space-y-3">
          {notice && (
            <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-100 text-xs font-semibold leading-relaxed">
              {notice}
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>{status}</span>
            {devices.length > 1 && (
              <select
                aria-label="Camera"
                value={deviceId}
                onChange={(e) => startCamera(e.target.value)}
                className="bg-slate-800 border border-slate-600 rounded-lg px-2 py-1 text-xs"
              >
                {devices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>
                ))}
              </select>
            )}
          </div>

          <div className="flex gap-2">
            {continuous && (
              <button
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center gap-2 text-sm font-semibold"
              >
                Done scanning
              </button>
            )}
            <button
              onClick={() => startCamera(deviceId)}
              className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center gap-2 text-sm font-medium"
            >
              <Camera size={16} /> Restart camera
            </button>
            {hasTorch && (
              <button
                onClick={toggleTorch}
                aria-label="Toggle flashlight"
                title={torchOn ? 'Turn flashlight off' : 'Turn flashlight on (auto in low light)'}
                className={`px-3 py-2.5 rounded-xl flex items-center justify-center ${torchOn ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 hover:bg-slate-700'}`}
              >
                <Flashlight size={18} />
              </button>
            )}
          </div>

          <form onSubmit={submitManual} className="flex gap-2">
            <div className="relative flex-1">
              <Keyboard size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                placeholder="Type barcode or use USB scanner…"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-800 border border-slate-600 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
              />
            </div>
            <button type="submit" className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold">
              Add
            </button>
          </form>
          <p className="text-[11px] text-slate-400 text-center">
            {continuous
              ? 'Fast entry: camera stays on while you scan product after product. Low light turns torch on automatically.'
              : 'Scans one code, then closes. Low light turns torch on automatically. EAN-13/8, UPC-A/E, Code 128, Code 39, ITF.'}
          </p>
        </div>
      </div>
    </div>
  );
};
