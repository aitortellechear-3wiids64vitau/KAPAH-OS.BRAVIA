import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bus,
  Calendar,
  Camera,
  CloudSun,
  GraduationCap,
  Maximize2,
  Mic,
  Minimize2,
  Moon,
  Send,
  Sparkles,
  Target,
  Timer,
  Tv,
  VolumeX,
} from 'lucide-react';
import type { KapahSnapshot, TransitLiveStatus, WeatherSummary } from '../types/kapah';
import { KapahCoreOrb, type OrbState } from './KapahCoreOrb';

interface TvDisplayViewProps {
  snapshot: KapahSnapshot;
  orbState: OrbState;
  voiceSupported: boolean;
  voiceListening: boolean;
  voiceError: string | null;
  lastHeard: string;
  lastReply: string;
  onExitTvMode: () => void;
  onVoiceCommand: (cmd: string) => Promise<void>;
}

type TvResolution = '720p' | '1080p' | 'fluid';

export const TvDisplayView: React.FC<TvDisplayViewProps> = ({
  snapshot,
  orbState,
  voiceSupported,
  voiceListening,
  voiceError,
  lastHeard,
  lastReply,
  onExitTvMode,
  onVoiceCommand,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [resolutionMode, setResolutionMode] = useState<TvResolution>('720p');
  const [screensaver, setScreensaver] = useState(false);
  const [transit, setTransit] = useState<TransitLiveStatus | null>(null);
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [hwCameraCount, setHwCameraCount] = useState<number | null>(null);
  const [hwMicCount, setHwMicCount] = useState<number | null>(null);
  const [tvPrompt, setTvPrompt] = useState('');
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [transitRes, weatherRes] = await Promise.all([
          fetch('/api/transit/status'),
          fetch('/api/weather'),
        ]);
        if (transitRes.ok) setTransit((await transitRes.json()) as TransitLiveStatus);
        if (weatherRes.ok) setWeather((await weatherRes.json()) as WeatherSummary);
      } catch {
        // Offline / network transient handled cleanly in UI
      }
    };
    void loadData();
    const poll = window.setInterval(() => void loadData(), 120_000);
    return () => window.clearInterval(poll);
  }, []);

  // Honest real browser media hardware check (never simulates nonexistent devices)
  useEffect(() => {
    let mounted = true;
    const probeDevices = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) {
        if (mounted) {
          setHwCameraCount(0);
          setHwMicCount(0);
        }
        return;
      }
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!mounted) return;
        setHwCameraCount(list.filter((d) => d.kind === 'videoinput').length);
        setHwMicCount(list.filter((d) => d.kind === 'audioinput').length);
      } catch {
        if (mounted) {
          setHwCameraCount(0);
          setHwMicCount(0);
        }
      }
    };
    void probeDevices();
    return () => {
      mounted = false;
    };
  }, []);

  const moveDpadFocus = useCallback((dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => {
    const container = rootRef.current;
    if (!container) return;
    const focusables = Array.from(
      container.querySelectorAll<HTMLElement>('[data-tv-focus]:not([disabled])')
    ).filter((el) => el.offsetParent !== null);

    if (focusables.length === 0) return;

    const active = document.activeElement as HTMLElement | null;
    const currentIndex = active ? focusables.indexOf(active) : -1;
    if (currentIndex === -1) {
      focusables[0].focus();
      return;
    }

    const currRect = focusables[currentIndex].getBoundingClientRect();
    const cx = currRect.left + currRect.width / 2;
    const cy = currRect.top + currRect.height / 2;

    let bestEl: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < focusables.length; i += 1) {
      if (i === currentIndex) continue;
      const candidate = focusables[i];
      const r = candidate.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + r.height / 2;
      const dx = tx - cx;
      const dy = ty - cy;

      const inDirection =
        (dir === 'ArrowRight' && dx > 8) ||
        (dir === 'ArrowLeft' && dx < -8) ||
        (dir === 'ArrowDown' && dy > 8) ||
        (dir === 'ArrowUp' && dy < -8);

      if (!inDirection) continue;

      const primary = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
      const cross = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
      const score = primary + cross * 2.2;
      if (score < bestScore) {
        bestScore = score;
        bestEl = candidate;
      }
    }

    if (bestEl) {
      bestEl.focus();
    } else {
      const delta = dir === 'ArrowRight' || dir === 'ArrowDown' ? 1 : -1;
      const nextIdx = (currentIndex + delta + focusables.length) % focusables.length;
      focusables[nextIdx].focus();
    }
  }, []);

  useEffect(() => {
    // Focus primary quick prompt on entry for remote D-pad control
    const first = rootRef.current?.querySelector<HTMLElement>('[data-tv-focus]');
    first?.focus();
  }, [screensaver]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (screensaver) setScreensaver(false);
        else onExitTvMode();
        return;
      }
      if (screensaver) {
        setScreensaver(false);
        return;
      }

      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const isTextInput = targetTag === 'INPUT' || targetTag === 'TEXTAREA';

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        if (isTextInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          return;
        }
        e.preventDefault();
        moveDpadFocus(e.key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screensaver, onExitTvMode, moveDpadFocus]);

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  const cycleResolution = () => {
    setResolutionMode((prev) => (prev === '720p' ? '1080p' : prev === '1080p' ? 'fluid' : '720p'));
  };

  const handleSendTvPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tvPrompt.trim();
    if (!clean || sendingPrompt) return;
    setSendingPrompt(true);
    try {
      await onVoiceCommand(clean);
      setTvPrompt('');
    } finally {
      setSendingPrompt(false);
    }
  };

  const timeStr = now.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const secStr = now.toLocaleTimeString('es-ES', { second: '2-digit' }).slice(-2);
  const dateStr = now.toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  if (screensaver) {
    return (
      <div
        onClick={() => setScreensaver(false)}
        tabIndex={0}
        className="fixed inset-0 z-50 bg-[#02050c] text-slate-100 flex flex-col items-center justify-center p-10 cursor-pointer select-none"
      >
        <KapahCoreOrb state={orbState} size="lg" label="Pantalla de descanso" />
        <div className="mt-8 font-mono text-8xl font-semibold tracking-tight text-slate-50 tabular-nums">
          {timeStr}
        </div>
        <p className="mt-3 text-xl text-cyan-300/80 capitalize">{dateStr}</p>
        {weather?.online && weather.temperatureC !== null && (
          <p className="mt-2 font-mono text-lg text-slate-300 tabular-nums">
            {weather.city} · {Math.round(weather.temperatureC)} °C · {weather.conditionLabel}
          </p>
        )}
        <p className="mt-8 text-sm text-slate-500">
          Pulsa cualquier tecla del mando o toca la pantalla para volver a KAPAH TV
        </p>
      </div>
    );
  }

  const containerSizeClass =
    resolutionMode === '720p'
      ? 'max-w-[1280px] min-h-[700px]'
      : resolutionMode === '1080p'
        ? 'max-w-[1900px] min-h-[960px]'
        : 'max-w-[1760px] min-h-[85vh]';

  return (
    <div
      ref={rootRef}
      className="min-h-screen bg-[#040811] text-slate-100 flex flex-col items-center justify-center p-3 sm:p-5"
    >
      <div
        className={`w-full rounded-2xl border border-sky-400/20 bg-[#070d1c]/95 backdrop-blur-xl p-5 sm:p-7 flex flex-col justify-between gap-5 shadow-2xl ${containerSizeClass}`}
      >
        {/* TV Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-400/15 pb-4">
          <div className="flex flex-wrap items-baseline gap-4">
            <span className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
              KAPAH <span className="text-cyan-400">TV</span>
            </span>
            <span className="text-sm text-slate-400 capitalize">{dateStr}</span>
            {weather && (
              <span className="inline-flex items-center gap-1.5 text-sm font-mono text-cyan-200 tabular-nums">
                <CloudSun className="w-4 h-4 text-cyan-400" />
                {weather.online && weather.temperatureC !== null
                  ? `${weather.city} ${Math.round(weather.temperatureC)} °C · ${weather.conditionLabel}`
                  : `Clima ${weather.city}: sin conexión`}
              </span>
            )}
            {snapshot.systemFlags.notificationsMuted && (
              <span className="inline-flex items-center gap-1.5 text-sm text-amber-300">
                <VolumeX className="w-4 h-4" /> Modo {snapshot.systemFlags.focusMode}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="font-mono text-3xl sm:text-4xl font-semibold text-cyan-200 tabular-nums mr-2">
              {timeStr}
              <span className="text-lg text-slate-500 ml-1">{secStr}</span>
            </div>

            <button
              type="button"
              data-tv-focus="resolution"
              onClick={cycleResolution}
              className="rounded-lg border border-sky-400/25 px-3 py-2 text-xs font-mono text-slate-200 hover:border-cyan-400 cursor-pointer"
            >
              {resolutionMode === '720p'
                ? '720p Bravia'
                : resolutionMode === '1080p'
                  ? '1080p Full HD'
                  : '16:9 Fluido'}
            </button>

            <button
              type="button"
              data-tv-focus="screensaver"
              onClick={() => setScreensaver(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400 cursor-pointer"
            >
              <Moon className="w-4 h-4 text-cyan-400" /> Descanso
            </button>

            <button
              type="button"
              data-tv-focus="fullscreen"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400 cursor-pointer"
              aria-label="Pantalla completa"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              data-tv-focus="exit-tv"
              onClick={onExitTvMode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Tv className="w-4 h-4" /> Salir TV
            </button>
          </div>
        </header>

        {/* Honest Hardware & AI Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Mic className={`w-3.5 h-3.5 ${voiceListening ? 'text-rose-400' : 'text-cyan-400'}`} />
              {voiceListening
                ? 'Micrófono activo escuchando'
                : voiceSupported
                  ? `Voz lista (${hwMicCount ?? 0} entrada/s detectada/s)`
                  : 'Navegador TV sin Web Speech: usa teclado o mando'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-cyan-400" />
              {hwCameraCount === null
                ? 'Comprobando cámara...'
                : hwCameraCount > 0
                  ? `Cámara detectada (${hwCameraCount})`
                  : 'Sin cámara USB conectada'}
            </span>
          </div>
          <span className="font-mono text-slate-500">
            IA: {snapshot.systemFlags.aiProvider.toUpperCase()} ({snapshot.systemFlags.aiModel})
            {snapshot.systemFlags.briefTvReplies ? ' · Modo TV breve' : ''}
          </span>
        </div>

        {/* Main TV Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
          {/* Voice / Text AI Core + Greeting */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 flex flex-col items-center justify-between text-center gap-4">
            <div>
              <p className="text-sm text-cyan-300">Sony Bravia KD-32W800 · D-Pad Ready</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-slate-50">
                Hola, {snapshot.systemFlags.operatorName}
              </h2>
            </div>

            <button
              type="button"
              data-tv-focus="ask-daily"
              onClick={() => void onVoiceCommand('¿Qué tengo hoy y qué tiempo hace?')}
              className="rounded-full p-2 cursor-pointer"
              aria-label="Consultar resumen del día a KAPAH"
            >
              <KapahCoreOrb
                state={orbState}
                size="lg"
                label={
                  voiceSupported
                    ? `Di «${snapshot.systemFlags.wakeWord}» o pulsa OK`
                    : 'Pulsa OK para resumen'
                }
              />
            </button>

            <form onSubmit={handleSendTvPrompt} className="w-full flex gap-2">
              <input
                type="text"
                data-tv-focus="tv-prompt-input"
                value={tvPrompt}
                onChange={(e) => setTvPrompt(e.target.value)}
                placeholder="Escribe pregunta con mando o teclado..."
                className="flex-1 rounded-lg border border-sky-400/25 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                data-tv-focus="tv-prompt-send"
                disabled={sendingPrompt || !tvPrompt.trim()}
                className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
                aria-label="Enviar pregunta a KAPAH"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            <div className="w-full space-y-2 text-left border-t border-sky-400/15 pt-3">
              {voiceError && (
                <p className="flex items-start gap-1.5 text-xs text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{voiceError}</span>
                </p>
              )}
              {lastHeard ? (
                <p className="text-xs text-cyan-300 truncate">Orden: «{lastHeard}»</p>
              ) : (
                <p className="text-xs text-slate-400">
                  Usa las flechas y OK del mando para navegar por los botones inferiores o preguntar.
                </p>
              )}
              {lastReply && (
                <p className="text-sm text-slate-100 line-clamp-4 leading-snug">{lastReply}</p>
              )}
            </div>
          </section>

          {/* Agenda & Goals */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-sky-400/15 pb-2.5">
              <Calendar className="w-5 h-5 text-cyan-400" />
              <h3 className="font-display text-lg font-semibold text-slate-100">Agenda de Hoy</h3>
            </div>

            {snapshot.calendarEvents.length === 0 ? (
              <p className="text-sm text-slate-400">Sin eventos próximos.</p>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.calendarEvents.slice(0, 3).map((ev) => (
                  <li key={ev.id} className="text-base">
                    <p className="font-medium text-slate-100">
                      {ev.title}{' '}
                      {ev.is_demo === 1 && <span className="text-xs text-amber-300">(Demo)</span>}
                    </p>
                    <p className="text-sm font-mono text-cyan-300 tabular-nums">
                      {ev.start_time.slice(11, 16)} {ev.location ? `· ${ev.location}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            <div className="border-t border-sky-400/15 pt-3 space-y-2.5">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-cyan-400" />
                <h3 className="font-display text-lg font-semibold text-slate-100">Objetivos</h3>
              </div>
              {snapshot.goals.slice(0, 2).map((g) => (
                <div key={g.id} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-200 truncate">{g.title}</span>
                    <span className="font-mono text-cyan-300 tabular-nums">{g.progress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400"
                      style={{ width: `${g.progress}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Morning Bus 174 (Stop 5255) + Active Timers + Today Study */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-sky-400/15 pb-2.5">
              <Bus className="w-5 h-5 text-cyan-400" />
              <h3 className="font-display text-lg font-semibold text-slate-100">
                Bus {snapshot.transitConfig.favorite_lines || '174'} · Parada {snapshot.transitConfig.stop_id || '5255'}
              </h3>
            </div>

            {!transit || transit.departures.length === 0 ? (
              <p className="text-sm text-slate-400 leading-relaxed">
                {transit?.statusMessage || 'Configura tu parada habitual en KAPAH Transit.'}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {transit.departures.slice(0, 3).map((dep, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-base font-medium text-slate-100">
                        L{dep.line} · {dep.destination}
                      </p>
                      <p className="text-xs text-slate-400">{dep.sourceLabel}</p>
                    </div>
                    <span className="font-mono text-xl font-bold text-cyan-300 tabular-nums">
                      {dep.isRealtime && dep.estimateMinutes !== null
                        ? `${dep.estimateMinutes} min`
                        : dep.scheduledTime}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {snapshot.timers.some((t) => t.status === 'running') && (
              <div className="border-t border-sky-400/15 pt-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Timer className="w-5 h-5 text-cyan-400" />
                  <h3 className="font-display text-lg font-semibold text-slate-100">
                    Temporizadores
                  </h3>
                </div>
                <ul className="space-y-1.5 text-sm">
                  {snapshot.timers
                    .filter((t) => t.status === 'running')
                    .slice(0, 2)
                    .map((t) => {
                      const remSec = Math.max(0, Math.floor((t.target_epoch_ms - now.getTime()) / 1000));
                      const m = Math.floor(remSec / 60);
                      const s = remSec % 60;
                      return (
                        <li key={t.id} className="flex items-center justify-between gap-2">
                          <span className="text-slate-200 truncate">{t.label}</span>
                          <span className="font-mono font-bold text-cyan-300 tabular-nums">
                            {String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}

            <div className="border-t border-sky-400/15 pt-3 space-y-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-cyan-400" />
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  Estudio y Tareas
                </h3>
              </div>
              <ul className="space-y-1.5 text-sm text-slate-200">
                {snapshot.studySessions
                  .filter((s) => s.session_date === now.toISOString().slice(0, 10) && s.status === 'pending')
                  .slice(0, 2)
                  .map((s) => (
                    <li key={`study-${s.id}`} className="truncate text-cyan-200">
                      · Estudio: {s.topic} ({s.duration_minutes}m)
                    </li>
                  ))}
                {snapshot.tasks
                  .filter((t) => t.status !== 'completed')
                  .slice(0, 2)
                  .map((t) => (
                    <li key={t.id} className="truncate">
                      · {t.title}
                    </li>
                  ))}
              </ul>
            </div>
          </section>
        </div>

        {/* TV Quick Actions Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-sky-400/15 pt-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>Navegación con flechas + OK · Escape/Atrás para volver</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'cmd-today', label: '¿Qué tengo hoy?', cmd: '¿Qué tengo hoy?' },
              { id: 'cmd-bus', label: 'Siguiente autobús', cmd: '¿Cuándo pasa el siguiente autobús?' },
              { id: 'cmd-weather', label: 'Tiempo ahora', cmd: '¿Qué tiempo hace ahora y qué me recomiendas?' },
              { id: 'cmd-rest', label: 'Modo Descanso', cmd: 'Activa la rutina Modo Descanso' },
            ].map((btn) => (
              <button
                key={btn.id}
                type="button"
                data-tv-focus={btn.id}
                onClick={() => void onVoiceCommand(btn.cmd)}
                className="rounded-lg border border-sky-400/25 bg-slate-900 px-3.5 py-2 text-xs text-cyan-200 hover:border-cyan-400 cursor-pointer"
              >
                {btn.label}
              </button>
            ))}
          </div>
        </footer>
      </div>
    </div>
  );
};
