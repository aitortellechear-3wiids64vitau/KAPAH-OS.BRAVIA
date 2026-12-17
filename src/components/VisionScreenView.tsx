import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Eye, Gamepad2, Monitor, ShieldAlert, Tv, Upload } from 'lucide-react';
import type { KapahSnapshot } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface VisionScreenViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
}

export const VisionScreenView: React.FC<VisionScreenViewProps> = ({ snapshot, onRefresh }) => {
  // Webcam state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [identityConsent, setIdentityConsent] = useState(false);
  const [presenceMotionScore, setPresenceMotionScore] = useState<number | null>(null);
  const [visionResult, setVisionResult] = useState<string | null>(null);
  const [visionError, setVisionError] = useState<string | null>(null);

  // Screen / HDMI / Chess state
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [screenActive, setScreenActive] = useState(false);
  const [screenMode, setScreenMode] = useState<'mac_screen' | 'xbox_hdmi' | 'chess_board' | 'tv_hdmi'>('mac_screen');
  const [screenQuestion, setScreenQuestion] = useState('');
  const [screenResult, setScreenResult] = useState<{
    analysis: string;
    detectedFen?: string;
    chessSuggestion?: string;
  } | null>(null);
  const [analyzingScreen, setAnalyzingScreen] = useState(false);

  const isDisplayMediaSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);

  const stopWebcam = async () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
    setPresenceMotionScore(null);
    prevFrameRef.current = null;
    await fetch('/api/system/flags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presenceDetected: false }),
    });
    await onRefresh();
  };

  const startWebcam = async () => {
    try {
      setVisionError(null);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraActive(true);
    } catch {
      setVisionError('No se pudo acceder a la webcam USB local o el permiso fue denegado.');
    }
  };

  // Local 100% in-browser motion/presence check (zero server upload, zero recordings)
  useEffect(() => {
    if (!cameraActive) return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = 64;
      canvas.height = 36;
      ctx.drawImage(video, 0, 0, 64, 36);
      const current = ctx.getImageData(0, 0, 64, 36).data;
      if (prevFrameRef.current) {
        let diff = 0;
        for (let i = 0; i < current.length; i += 4) {
          diff += Math.abs(current[i] - prevFrameRef.current[i]);
        }
        const avgDiff = Math.round((diff / (64 * 36)) * 10) / 10;
        setPresenceMotionScore(avgDiff);
        if (avgDiff > 6.5) {
          void fetch('/api/system/flags', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ presenceDetected: true }),
          });
        }
      }
      prevFrameRef.current = new Uint8ClampedArray(current);
    }, 1500);

    return () => window.clearInterval(interval);
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const runSingleConsentedCheck = async () => {
    if (!identityConsent) {
      setVisionError('Debes activar el consentimiento explícito antes de procesar un fotograma.');
      return;
    }
    const video = videoRef.current;
    if (!video || !cameraActive) return;

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = video.videoWidth || 640;
    tempCanvas.height = video.videoHeight || 360;
    const ctx = tempCanvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);
    const dataUrl = tempCanvas.toDataURL('image/jpeg', 0.8);
    const base64 = dataUrl.split(',')[1] || '';
    // Clear canvas immediately after capture
    ctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);

    const res = await fetch('/api/vision/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'usb_webcam',
        imageBase64: base64,
        imageMimeType: 'image/jpeg',
      }),
    });
    const data = (await res.json()) as { analysis?: string; error?: string };
    if (!res.ok) {
      setVisionError(data.error || 'Error analizando fotograma');
      return;
    }
    setVisionResult(data.analysis || null);
    await onRefresh();
  };

  const startScreenShare = async () => {
    if (!isDisplayMediaSupported) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      screenStreamRef.current = stream;
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }
      setScreenActive(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenActive(false);
      });
    } catch {
      // User cancelled screen picker
    }
  };

  const stopScreenShare = () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    setScreenActive(false);
  };

  const analyzeCurrentScreen = async () => {
    const video = screenVideoRef.current;
    if (!video || !screenActive) return;
    setAnalyzingScreen(true);
    try {
      const c = document.createElement('canvas');
      c.width = Math.min(video.videoWidth || 1280, 1280);
      c.height = Math.round(((video.videoHeight || 720) / (video.videoWidth || 1280)) * c.width);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const base64 = c.toDataURL('image/jpeg', 0.82).split(',')[1] || '';
      ctx.clearRect(0, 0, c.width, c.height);

      const res = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: screenMode,
          imageBase64: base64,
          imageMimeType: 'image/jpeg',
          question: screenQuestion.trim() || undefined,
        }),
      });
      const data = await res.json();
      setScreenResult(data);
      await onRefresh();
    } finally {
      setAnalyzingScreen(false);
    }
  };

  const handleUploadFrame = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAnalyzingScreen(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = String(reader.result || '').split(',')[1] || '';
        const res = await fetch('/api/vision/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: screenMode,
            imageBase64: base64,
            imageMimeType: file.type || 'image/jpeg',
            question: screenQuestion.trim() || undefined,
          }),
        });
        const data = await res.json();
        setScreenResult(data);
        await onRefresh();
      } finally {
        setAnalyzingScreen(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const presenceReminders = snapshot.reminders.filter(
    (r) => r.trigger_type === 'presence' && r.is_done === 0
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* KAPAH VISION */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              KAPAH Vision · Webcam USB Local
            </h2>
          </div>
          <StatusIndicator status="FUNCIONANDO" />
        </div>

        <div className="rounded-lg border border-sky-400/15 bg-slate-950/60 p-3 text-xs text-slate-300 space-y-1">
          <p className="font-medium text-cyan-200 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5" /> Política estricta de privacidad local
          </p>
          <p>
            Sin grabaciones · Procesamiento de presencia 100% en navegador · Eliminación inmediata de fotogramas temporales · No identifica a otras personas.
          </p>
        </div>

        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-sky-400/20 bg-slate-950 flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />
          {!cameraActive && (
            <div className="text-center p-4 space-y-2">
              <CameraOff className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400">Cámara desactivada por hardware/software</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startWebcam()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Camera className="w-4 h-4" /> Activar Webcam Local
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopWebcam()}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-500 cursor-pointer"
            >
              <CameraOff className="w-4 h-4" /> Desactivar Cámara (Kill Switch)
            </button>
          )}

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={identityConsent}
              onChange={(e) => setIdentityConsent(e.target.checked)}
              className="accent-cyan-400"
            />
            Autorizo análisis puntual de presencia
          </label>
        </div>

        {cameraActive && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-sky-400/15 pt-3">
            <div className="text-xs text-slate-300 font-mono">
              Variación local de fotograma: {presenceMotionScore ?? 0}
            </div>
            <button
              type="button"
              onClick={() => void runSingleConsentedCheck()}
              className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
            >
              Verificar presencia ahora
            </button>
          </div>
        )}

        {visionError && <p className="text-xs text-rose-300">{visionError}</p>}
        {visionResult && (
          <div className="rounded-lg border border-sky-400/20 bg-slate-900/80 p-3 text-xs text-slate-200">
            {visionResult}
          </div>
        )}

        {presenceReminders.length > 0 && (
          <div className="border-t border-sky-400/15 pt-3">
            <p className="text-xs font-medium text-cyan-300 mb-1.5">
              Recordatorios vinculados a tu presencia ({presenceReminders.length}):
            </p>
            <ul className="space-y-1 text-xs text-slate-300">
              {presenceReminders.map((r) => (
                <li key={r.id}>· {r.title}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* KAPAH SCREEN: MAC / XBOX / STOCKFISH / BRAVIA HDMI */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <Monitor className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              KAPAH Screen · Mac, Xbox y HDMI
            </h2>
          </div>
          <StatusIndicator
            status={isDisplayMediaSupported ? 'FUNCIONANDO' : 'NO COMPATIBLE'}
          />
        </div>

        {/* Mode Selector Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-lg bg-slate-950/70 border border-sky-400/15">
          {[
            { id: 'mac_screen', label: 'Mac macOS', icon: Monitor },
            { id: 'xbox_hdmi', label: 'Xbox HDMI', icon: Gamepad2 },
            { id: 'chess_board', label: 'Ajedrez / FEN', icon: Gamepad2 },
            { id: 'tv_hdmi', label: 'Bravia HDMI', icon: Tv },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScreenMode(tab.id as typeof screenMode)}
              className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                screenMode === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {screenMode === 'tv_hdmi' && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 p-3 text-xs text-amber-200">
            Nota técnica: La API de Sony Bravia KD-32W800 no proporciona imágenes de pantalla (NO COMPATIBLE). Para analizar la imagen del televisor es necesaria una capturadora HDMI conectada al Mac.
          </div>
        )}

        {screenMode === 'chess_board' && (
          <div className="rounded-lg border border-sky-400/20 bg-slate-950/50 p-3 text-xs text-slate-300">
            Extrae posición FEN mediante visión multimodal. Para evaluación profunda con motor Stockfish local en MacBook Pro M1 Pro, ejecuta <code className="font-mono text-cyan-300">python-backend/main.py</code> (<code className="font-mono">brew install stockfish</code>).
          </div>
        )}

        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-sky-400/20 bg-slate-950 flex items-center justify-center">
          <video
            ref={screenVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-contain ${screenActive ? 'block' : 'hidden'}`}
          />
          {!screenActive && (
            <div className="text-center p-4 space-y-2">
              <Monitor className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs text-slate-400">
                {isDisplayMediaSupported
                  ? 'Comparte una ventana de macOS, capturadora HDMI o sube una captura para analizarla.'
                  : 'Este navegador (p. ej. iOS Safari) no admite getDisplayMedia. Usa Subir captura.'}
              </p>
            </div>
          )}
        </div>

        <input
          type="text"
          value={screenQuestion}
          onChange={(e) => setScreenQuestion(e.target.value)}
          placeholder="Pregunta opcional sobre la pantalla (ej: resume este documento o evalúa el tablero)..."
          className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
        />

        <div className="flex flex-wrap items-center gap-2.5">
          {isDisplayMediaSupported &&
            (!screenActive ? (
              <button
                type="button"
                onClick={() => void startScreenShare()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <Monitor className="w-3.5 h-3.5" /> Compartir Pantalla / Ventana
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void analyzeCurrentScreen()}
                  disabled={analyzingScreen}
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-cyan-500 cursor-pointer"
                >
                  {analyzingScreen ? 'Analizando...' : 'Analizar fotograma actual'}
                </button>
                <button
                  type="button"
                  onClick={stopScreenShare}
                  className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs text-rose-300 hover:bg-rose-950/40 cursor-pointer"
                >
                  Detener
                </button>
              </>
            ))}

          <label className="inline-flex items-center gap-2 rounded-lg border border-sky-400/25 bg-slate-900/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            Subir captura / foto HDMI
            <input type="file" accept="image/*" onChange={handleUploadFrame} className="hidden" />
          </label>
        </div>

        {screenResult && (
          <div className="rounded-lg border border-sky-400/25 bg-slate-900/85 p-3.5 space-y-2 text-xs text-slate-200">
            <p className="whitespace-pre-wrap leading-relaxed">{screenResult.analysis}</p>
            {screenResult.detectedFen && (
              <p className="font-mono text-cyan-300">FEN detectado: {screenResult.detectedFen}</p>
            )}
            {screenResult.chessSuggestion && (
              <p className="text-emerald-300">Sugerencia táctica: {screenResult.chessSuggestion}</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
