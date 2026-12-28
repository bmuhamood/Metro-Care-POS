import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Camera,
  Flashlight,
  FlashlightOff,
  ScanText,
  ImagePlus,
  Loader2,
  AlertCircle,
  Check,
} from 'lucide-react';
import {
  recognizeProductNameCandidates,
  releaseProductNameOcrWorker,
} from '../../utils/productNameOcr';

interface ProductNameOcrModalProps {
  currentName?: string;
  onPick: (name: string) => void;
  onClose: () => void;
}

const LOW_LIGHT_AVG = 88; // average 0..255 luma below this turns torch on automatically

export default function ProductNameOcrModal({ currentName = '', onPick, onClose }: ProductNameOcrModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const torchPrefRef = useRef<boolean | null>(null); // null = automatic
  const torchActiveRef = useRef(false);
  const capsRef = useRef<MediaTrackCapabilities & { torch?: boolean }>({});
  const aliveRef = useRef(true);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraMsg, setCameraMsg] = useState('Starting camera...');
  const [hasTorch, setHasTorch] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [candidates, setCandidates] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applyTorch = useCallback(async (on: boolean): Promise<boolean> => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !capsRef.current.torch) return false;
    const attempts: any[] = [
      { advanced: [{ torch: on, fillLightMode: on ? 'flash' : 'off' }] },
      { advanced: [{ torch: on }] },
      { torch: on },
    ];
    for (const c of attempts) {
      try {
        await track.applyConstraints(c);
        torchActiveRef.current = on;
        if (aliveRef.current) setTorchOn(on);
        return true;
      } catch { /* try next constraint form */ }
    }
    return false;
  }, []);

  const toggleTorch = () => {
    const next = !torchOn;
    torchPrefRef.current = next;
    void applyTorch(next);
  };

  const stopCamera = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraReady(false);
    setCameraMsg('Starting camera...');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraMsg('Live camera is not available here. Use "Take photo" or "Upload photo" below.');
      return;
    }
    let stream: MediaStream | null = null;
    const sets: MediaStreamConstraints[] = [
      {
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          // @ts-expect-error non-standard focus/exposure hints supported on Android Chrome
          advanced: [{ focusMode: 'continuous' }, { exposureMode: 'continuous' }],
        },
      },
      { audio: false, video: { facingMode: { ideal: 'environment' } } },
      { audio: false, video: true },
    ];
    let lastErr: any = null;
    for (const cs of sets) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(cs);
        break;
      } catch (e: any) {
        lastErr = e;
        if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') break;
      }
    }
    if (!stream) {
      if (!aliveRef.current) return;
      const name = lastErr?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraMsg('Camera permission was denied. Allow camera in browser settings, or use "Take photo" / "Upload photo" below.');
      } else {
        setCameraMsg('Live camera could not start. Use "Take photo" or "Upload photo" below.');
      }
      return;
    }
    if (!aliveRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    const track = stream.getVideoTracks()[0];
    const caps = (track?.getCapabilities?.() || {}) as MediaTrackCapabilities & { torch?: boolean };
    capsRef.current = caps;
    setHasTorch(!!caps.torch);
    if (track) {
      for (const af of [{ advanced: [{ focusMode: 'continuous' }] }, { focusMode: 'continuous' }] as any[]) {
        try { await track.applyConstraints(af); break; } catch { /* optional */ }
      }
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      try { await video.play(); } catch { /* muted/playsInline handles autoplay */ }
    }
    if (!aliveRef.current) return;
    setCameraReady(true);
    setCameraMsg('');

    // Low-light brightness monitor for automatic torch.
    const small = document.createElement('canvas');
    small.width = 32;
    small.height = 32;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    let lastCheck = 0;
    const loop = (ts: number) => {
      if (!aliveRef.current || !streamRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      if (!sctx || !videoRef.current || videoRef.current.readyState < 2 || ts - lastCheck < 500) return;
      lastCheck = ts;
      sctx.drawImage(videoRef.current, 0, 0, 32, 32);
      const d = sctx.getImageData(0, 0, 32, 32).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      const dark = sum / (d.length / 4) < LOW_LIGHT_AVG;
      if (caps.torch && torchPrefRef.current === null) {
        if (dark && !torchActiveRef.current) void applyTorch(true);
        else if (!dark && torchActiveRef.current) void applyTorch(false);
      }
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [applyTorch, stopCamera]);

  useEffect(() => {
    aliveRef.current = true;
    void startCamera();
    return () => {
      aliveRef.current = false;
      stopCamera();
      void releaseProductNameOcrWorker();
    };
  }, [startCamera, stopCamera]);

  const runRecognition = async (canvas: HTMLCanvasElement) => {
    setBusy(true);
    setError('');
    setConfirmReplace(false);
    setStatusText('Preparing text reader...');
    setProgress(0.02);
    setPreviewUrl(canvas.toDataURL('image/jpeg', 0.85));
    try {
      const res = await recognizeProductNameCandidates(canvas, (p) => {
        if (!aliveRef.current) return;
        setStatusText(p.status);
        setProgress(p.progress);
      });
      if (!aliveRef.current) return;
      if (!res.candidates.length) {
        setCandidates([]);
        setSelected([]);
        setDraft('');
        setError('No clear product name was read. Move closer so the name fills the green box, avoid glare, hold steady, and try again (or type/edit below).');
      } else {
        setCandidates(res.candidates);
        setSelected(res.best ? [res.best] : []);
        setDraft(res.best || '');
      }
    } catch (e) {
      if (!aliveRef.current) return;
      const msg = e instanceof Error ? e.message : 'Could not read the photo.';
      setError(
        /fetch|network|404|load/i.test(msg)
          ? `Could not load the offline text reader (${msg}). Connect to the internet once so the browser caches the reader, then it works offline too.`
          : `Could not read text from this photo: ${msg}`
      );
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setError('Camera is not ready yet. Wait a second and tap Capture & Read Name, or use "Take photo".');
      return;
    }
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // Crop to the green guide box (left 6%, width 88%, top 26%, height 48% of the preview container),
    // accounting for object-cover scaling so prices/barcodes outside the box are excluded.
    let sx = 0, sy = 0, sw = vw, sh = vh;
    const container = video.parentElement;
    if (container) {
      const rect = container.getBoundingClientRect();
      const cw = rect.width || vw;
      const ch = rect.height || vh;
      const scale = Math.max(cw / vw, ch / vh);
      const offX = (cw - vw * scale) / 2;
      const offY = (ch - vh * scale) / 2;
      const pad = 0.012;
      const bx = (0.06 - pad) * cw;
      const by = (0.26 - pad) * ch;
      const bw = (0.88 + pad * 2) * cw;
      const bh = (0.48 + pad * 2) * ch;
      sx = Math.max(0, Math.floor((bx - offX) / scale));
      sy = Math.max(0, Math.floor((by - offY) / scale));
      sw = Math.min(vw - sx, Math.ceil(bw / scale));
      sh = Math.min(vh - sy, Math.ceil(bh / scale));
    }
    if (sw < 10 || sh < 10) { sx = 0; sy = 0; sw = vw; sh = vh; }
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
    await runRecognition(canvas);
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a photo image file (JPG, PNG, WebP).');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not open this image.'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      await runRecognition(canvas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the chosen image.');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const toggleCandidate = (line: string) => {
    setConfirmReplace(false);
    const nextSelected = selected.includes(line)
      ? selected.filter((x) => x !== line)
      : [...selected, line];
    nextSelected.sort((a, b) => candidates.indexOf(a) - candidates.indexOf(b));
    setSelected(nextSelected);
    if (nextSelected.length) setDraft(nextSelected.join(' '));
  };

  const handleUse = () => {
    const value = draft.trim().replace(/\s+/g, ' ');
    if (!value) {
      setError('Choose a line or type the product name above first.');
      return;
    }
    if (currentName.trim() && currentName.trim() !== value && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    onPick(value);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/85 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[95vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-emerald-600 text-white">
          <div className="flex items-center gap-2 font-semibold">
            <ScanText size={20} />
            <span>Read Product Name from Label (Offline OCR)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-emerald-700" aria-label="Close">
            <X size={22} />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-3">
          <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-[4/3] max-h-72 w-full flex items-center justify-center">
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            {cameraReady ? (
              <>
                <div className="pointer-events-none absolute left-[6%] right-[6%] top-[26%] h-[48%] border-2 border-emerald-400 rounded-xl" />
                <div className="pointer-events-none absolute bottom-2 left-0 right-0 text-center text-[11px] text-white/90 drop-shadow">
                  Only text inside the green box is read — fit the product name inside it, hold steady, then tap Capture &amp; Read Name
                </div>
              </>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-slate-200 bg-slate-900/80">
                <p>{cameraMsg}</p>
              </div>
            )}
            {hasTorch && (
              <button
                type="button"
                onClick={toggleTorch}
                title={torchOn ? 'Turn flashlight off' : 'Turn flashlight on (auto in low light)'}
                className={`absolute top-3 right-3 px-3 py-2 rounded-xl flex items-center gap-1.5 text-xs font-semibold ${
                  torchOn ? 'bg-amber-500 text-slate-900' : 'bg-slate-800/90 text-white hover:bg-slate-700'
                }`}
              >
                {torchOn ? <Flashlight size={16} /> : <FlashlightOff size={16} />}
                {torchOn ? 'Torch on' : 'Torch off'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={captureFromVideo}
              disabled={busy || !cameraReady}
              className="sm:col-span-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm disabled:opacity-50"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
              {busy ? 'Reading...' : 'Capture & Read Name'}
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={busy}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-800 dark:text-slate-100 font-medium text-sm disabled:opacity-50"
            >
              <Camera size={16} /> Take photo
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-800 dark:text-slate-100 font-medium text-sm disabled:opacity-50"
            >
              <ImagePlus size={16} /> Upload photo
            </button>
          </div>
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileChosen} className="hidden" />
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChosen} className="hidden" />

          {busy && (
            <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-700 rounded-xl p-3">
              <div className="flex justify-between text-xs font-medium text-emerald-800 dark:text-emerald-200 mb-1.5">
                <span>{statusText || 'Reading...'}</span>
                <span>{Math.round(progress * 100)}%</span>
              </div>
              <div className="w-full h-2 bg-emerald-100 dark:bg-emerald-900 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.max(3, Math.round(progress * 100))}%` }} />
              </div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-1.5">
                First use loads the offline text model from this site (a few seconds). After that it also works offline.
              </p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-xl p-3 text-xs font-medium">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {previewUrl && (
            <div className="flex items-start gap-3">
              <img src={previewUrl} alt="Captured label" className="w-28 h-20 object-contain rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50" />
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                Read from the photo on the left. Pick a line below or edit the name directly — nothing is looked up online.
              </p>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">Product Name</label>
            <input
              type="text"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setSelected([]); setConfirmReplace(false); }}
              placeholder="Recognized name appears here (you can edit it)"
              className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>

          {candidates.length > 0 && (
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                Tap a line to use it, or tap several lines to join them into one name:
              </p>
              <div className="flex flex-wrap gap-2">
                {candidates.map((c) => {
                  const active = selected.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => toggleCandidate(c)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        active
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-700 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {active && <Check size={13} />}
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {confirmReplace && (
            <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-xl p-3">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                Replace current name &quot;{currentName}&quot; with &quot;{draft.trim()}&quot;?
              </p>
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={handleUse}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700"
                >
                  Yes, replace name
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReplace(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                >
                  Keep current
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3 bg-slate-50 dark:bg-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleUse}
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Check size={16} /> Use This Name
          </button>
        </div>
      </div>
    </div>
  );
}
