import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, CameraOff, Flashlight, Keyboard, Pause, Play, X } from 'lucide-react';

const SUPPORTED_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.QR_CODE,
];

const HINTS = new Map<DecodeHintType, any>([
  [DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS],
  [DecodeHintType.TRY_HARDER, false],
]);

const COOLDOWN_MS = 1200;

interface Props {
  onDetected: (barcode: string) => void;
  onClose: () => void;
  /** Play the built-in beep/vibration when a code is detected (default true). Set false when the caller plays its own success sound. */
  playSound?: boolean;
}

/** Shared direct camera scanner for desktop webcams and Android/iPhone rear cameras. */
export const BarcodeScannerModal: React.FC<Props> = ({ onDetected, onClose, playSound = true }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const lastReadRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const streamRef = useRef<MediaStream | null>(null);
  const activeRef = useRef(true);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [paused, setPaused] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('Starting camera…');
  const [lastValue, setLastValue] = useState('');
  const [manualValue, setManualValue] = useState('');

  const stopCamera = useCallback(() => {
    try { controlsRef.current?.stop(); } catch { /* ignore */ }
    controlsRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const feedback = useCallback((value: string) => {
    setLastValue(value);
    setStatus(`Scanned ${value}`);
    if (!playSound) return;
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(50);
    } catch { /* unsupported */ }
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = 0.06;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.07);
        osc.onended = () => { ctx.close().catch(() => {}); };
      }
    } catch { /* audio blocked until interaction */ }
  }, [playSound]);

  const startCamera = useCallback(async (preferredId?: string) => {
    stopCamera();
    setError('');
    setTorchOn(false);
    setHasTorch(false);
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
    try {
      const reader = readerRef.current || new BrowserMultiFormatReader(HINTS, { delayBetweenScanAttempts: 150 });
      readerRef.current = reader;
      const all = await BrowserMultiFormatReader.listVideoInputDevices().catch(() => [] as MediaDeviceInfo[]);
      setDevices(all);
      // Prefer the rear/environment camera on phones
      const rear = all.find((d) => /back|rear|environment/i.test(d.label || ''));
      const chosen = preferredId || rear?.deviceId || all[0]?.deviceId || undefined;
      if (chosen) setDeviceId(chosen);
      setStatus('Point the camera at a barcode…');
      const video = videoRef.current;
      if (!video) return;
      // Pass undefined when no device id is enumerated (some browsers hide devices until permission is granted).
      const controls = await reader.decodeFromVideoDevice(chosen, video, (result) => {
        if (!activeRef.current || !result) return;
        const value = result.getText()?.trim();
        if (!value) return;
        const now = Date.now();
        if (value === lastReadRef.current.value && now - lastReadRef.current.at < COOLDOWN_MS) return;
        lastReadRef.current = { value, at: now };
        feedback(value);
        onDetected(value);
      });
      controlsRef.current = controls;
      // Capability detection for torch
      const track = video.srcObject instanceof MediaStream ? video.srcObject.getVideoTracks()[0] : null;
      streamRef.current = video.srcObject instanceof MediaStream ? video.srcObject : null;
      const caps = (track?.getCapabilities?.() || {}) as MediaTrackCapabilities & { torch?: boolean };
      setHasTorch(!!caps.torch);
      setPaused(false);
    } catch (e: any) {
      const name = e?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError('Camera permission was denied. Allow camera access in your browser settings, or type the barcode below.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /No camera/i.test(e?.message || '')) {
        setError('No camera was found. Connect a webcam or type the barcode below.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setError('The camera is already in use by another app or tab. Close it and try again.');
      } else {
        setError(`Could not start the camera: ${e?.message || 'unknown error'}. Use manual entry below.`);
      }
      setStatus('Camera unavailable');
    }
  }, [feedback, onDetected, stopCamera]);

  useEffect(() => {
    activeRef.current = true;
    startCamera();
    return () => {
      activeRef.current = false;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const togglePause = () => {
    if (paused) {
      startCamera(deviceId);
    } else {
      stopCamera();
      setPaused(true);
      setStatus('Scanner paused');
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn } as any] });
      setTorchOn(!torchOn);
    } catch {
      setHasTorch(false);
    }
  };

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const value = manualValue.trim();
    if (!value) return;
    feedback(value);
    onDetected(value);
    setManualValue('');
  };

  return (
    <div className="fixed inset-0 bg-black/75 z-[70] flex items-center justify-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label="Scan product barcode">
      <div className="bg-slate-900 text-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl border border-slate-700">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
          <div className="flex items-center gap-2 font-semibold">
            <Camera size={18} className="text-emerald-400" />
            Scan Product
          </div>
          <button onClick={onClose} aria-label="Close scanner" className="p-2 rounded-lg hover:bg-slate-800">
            <X size={20} />
          </button>
        </div>

        <div className="relative bg-black aspect-[4/3] flex items-center justify-center overflow-hidden">
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
          {(!error && !paused) && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-[78%] h-[42%] border-2 border-emerald-400 rounded-xl shadow-[0_0_0_999px_rgba(0,0,0,0.45)]" />
            </div>
          )}
          {paused && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 gap-2">
              <Pause size={28} />
              <span className="text-sm">Scanner paused</span>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-6 text-center gap-2">
              <CameraOff size={28} className="text-amber-400" />
              <p className="text-sm text-amber-200">{error}</p>
            </div>
          )}
          {lastValue && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-emerald-600 text-xs font-semibold shadow">
              ✓ {lastValue}
            </div>
          )}
        </div>

        <div className="px-4 py-3 space-y-3">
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
            <button
              onClick={togglePause}
              disabled={!!error}
              className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center gap-2 text-sm font-medium"
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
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
            Supports EAN-13, EAN-8, UPC-A/E, Code 128, Code 39, ITF and weighing-scale labels.
          </p>
        </div>
      </div>
    </div>
  );
};
