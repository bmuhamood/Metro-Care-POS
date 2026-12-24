import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, SwitchCamera } from 'lucide-react';

/** Live camera capture for product photos (works on phones and desktops over HTTPS). */
export const ProductCameraCapture: React.FC<{
  onCapture: (file: File) => void;
  onClose: () => void;
}> = ({ onCapture, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    let cancelled = false;
    stop();
    setReady(false);
    setError('');
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: facing }, audio: false })
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError('Camera could not be opened. Allow camera permission in your browser and try again.');
      });
    return () => { cancelled = true; stop(); };
  }, [facing]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      onCapture(new File([blob], `product-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      onClose();
    }, 'image/jpeg', 0.85);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/90 p-4">
      <div className="bg-slate-900 rounded-2xl overflow-hidden w-full max-w-lg border border-slate-700 shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 text-white">
          <span className="font-semibold flex items-center gap-2"><Camera size={18} /> Take product photo</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-700"><X size={20} /></button>
        </div>
        <div className="relative bg-black aspect-[4/3] flex items-center justify-center">
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          {!ready && error ? (
            <p className="absolute inset-0 flex items-center justify-center text-center text-red-300 text-sm px-6">{error}</p>
          ) : !ready ? (
            <p className="absolute text-slate-300 text-sm">Starting camera…</p>
          ) : null}
        </div>
        <div className="flex items-center justify-center gap-3 p-4">
          <button onClick={() => setFacing((f) => f === 'environment' ? 'user' : 'environment')}
            className="p-3 rounded-full bg-slate-700 hover:bg-slate-600 text-white" title="Switch camera">
            <SwitchCamera size={20} />
          </button>
          <button onClick={capture} disabled={!ready}
            className="flex items-center gap-2 px-6 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold">
            <Camera size={18} /> Capture photo
          </button>
        </div>
      </div>
    </div>
  );
};
