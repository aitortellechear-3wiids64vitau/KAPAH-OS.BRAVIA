import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bus,
  Calendar,
  Maximize2,
  Minimize2,
  Moon,
  Sparkles,
  Target,
  Tv,
  VolumeX,
} from 'lucide-react';
import type { KapahSnapshot, TransitLiveStatus } from '../types/kapah';
import { KapahCoreOrb, type OrbState } from './KapahCoreOrb';

interface TvDisplayViewProps {
  snapshot: KapahSnapshot;
  orbState: OrbState;
  lastHeard: string;
  lastReply: string;
  onExitTvMode: () => void;
  onVoiceCommand: (cmd: string) => Promise<void>;
}

export const TvDisplayView: React.FC<TvDisplayViewProps> = ({
  snapshot,
  orbState,
  lastHeard,
  lastReply,
  onExitTvMode,
  onVoiceCommand,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [resolutionMode, setResolutionMode] = useState<'1366x768' | 'fluid'>('1366x768');
  const [screensaver, setScreensaver] = useState(false);
  const [transit, setTransit] = useState<TransitLiveStatus | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const loadTransit = async () => {
      try {
        const res = await fetch('/api/transit/status');
        if (res.ok) setTransit((await res.json()) as TransitLiveStatus);
      } catch {
        // Ignore transient network errors on TV
      }
    };
    void loadTransit();
    const poll = window.setInterval(() => void loadTransit(), 60000);
    return () => window.clearInterval(poll);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (screensaver) setScreensaver(false);
        else onExitTvMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screensaver, onExitTvMode]);

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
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
        onKeyDown={() => setScreensaver(false)}
        tabIndex={0}
        className="fixed inset-0 z-50 bg-[#02050c] text-slate-100 flex flex-col items-center justify-center p-10 cursor-pointer select-none"
      >
        <KapahCoreOrb state={orbState} size="lg" label="Pantalla de descanso" />
        <div className="mt-8 font-mono text-8xl font-semibold tracking-tight text-slate-50 tabular-nums">
          {timeStr}
        </div>
        <p className="mt-3 text-xl text-cyan-300/80 capitalize">{dateStr}</p>
        <p className="mt-8 text-sm text-slate-500">
          Pulsa cualquier tecla o toca la pantalla para volver a KAPAH TV Display
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#040811] text-slate-100 flex flex-col items-center justify-center p-3 sm:p-5">
      <div
        className={`w-full rounded-2xl border border-sky-400/20 bg-[#070d1c]/90 backdrop-blur-xl p-5 sm:p-7 flex flex-col justify-between gap-5 shadow-2xl ${
          resolutionMode === '1366x768' ? 'max-w-[1366px] min-h-[720px]' : 'max-w-[1760px] min-h-[85vh]'
        }`}
      >
        {/* TV Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-400/15 pb-4">
          <div className="flex items-baseline gap-4">
            <span className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
              KAPAH <span className="text-cyan-400">TV</span>
            </span>
            <span className="text-sm text-slate-400 capitalize">{dateStr}</span>
            {snapshot.systemFlags.notificationsMuted && (
              <span className="inline-flex items-center gap-1.5 text-sm text-amber-300">
                <VolumeX className="w-4 h-4" /> Modo {snapshot.systemFlags.focusMode}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="font-mono text-3xl sm:text-4xl font-semibold text-cyan-200 tabular-nums">
              {timeStr}
              <span className="text-lg text-slate-500 ml-1">{secStr}</span>
            </div>

            <button
              type="button"
              onClick={() =>
                setResolutionMode((m) => (m === '1366x768' ? 'fluid' : '1366x768'))
              }
              className="rounded-lg border border-sky-400/25 px-3 py-2 text-xs font-mono text-slate-200 hover:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
            >
              {resolutionMode === '1366x768' ? '1366×768 Bravia' : '16:9 Fluido'}
            </button>

            <button
              type="button"
              onClick={() => setScreensaver(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
            >
              <Moon className="w-4 h-4 text-cyan-400" /> Descanso
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-2 text-xs text-slate-200 hover:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
              aria-label="Pantalla completa"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onExitTvMode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
            >
              <Tv className="w-4 h-4" /> Salir TV
            </button>
          </div>
        </header>

        {/* Main 1366x768 Legible TV Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
          {/* Voice Core + Greeting */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 flex flex-col items-center justify-between text-center">
            <div>
              <p className="text-sm text-cyan-300">Sony Bravia KD-32W800 · 16:9</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-slate-50">
                Hola, {snapshot.systemFlags.operatorName}
              </h2>
            </div>

            <KapahCoreOrb
              state={orbState}
              size="lg"
              onClick={() => void onVoiceCommand('¿Qué tengo hoy y cuándo sale el próximo autobús?')}
              label={`Di «${snapshot.systemFlags.wakeWord}»`}
            />

            <div className="w-full space-y-2 text-left border-t border-sky-400/15 pt-3">
              {lastHeard ? (
                <p className="text-xs text-cyan-300 truncate">Orden: «{lastHeard}»</p>
              ) : (
                <p className="text-xs text-slate-400">
                  Pulsa el núcleo o di «{snapshot.systemFlags.wakeWord}, ¿qué tengo hoy?»
                </p>
              )}
              {lastReply && (
                <p className="text-sm text-slate-100 line-clamp-3 leading-snug">{lastReply}</p>
              )}
            </div>
          </section>

          {/* Agenda & Goals */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-sky-400/15 pb-2.5">
              <Calendar className="w-5 h-5 text-cyan-400" />
              <h3 className="font-display text-lg font-semibold text-slate-100">Agenda de Hoy</h3>
            </div>

            <ul className="space-y-2.5">
              {snapshot.calendarEvents.slice(0, 3).map((ev) => (
                <li key={ev.id} className="text-base">
                  <p className="font-medium text-slate-100">
                    {ev.title}{' '}
                    {ev.is_demo === 1 && <span className="text-xs text-amber-300">(Demo)</span>}
                  </p>
                  <p className="text-sm font-mono text-cyan-300">
                    {ev.start_time.slice(11, 16)} {ev.location ? `· ${ev.location}` : ''}
                  </p>
                </li>
              ))}
            </ul>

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

          {/* Morning Bus Transit + Notifications */}
          <section className="lg:col-span-4 rounded-xl border border-sky-400/20 bg-slate-950/65 p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-sky-400/15 pb-2.5">
              <Bus className="w-5 h-5 text-cyan-400" />
              <h3 className="font-display text-lg font-semibold text-slate-100">
                Autobuses ({snapshot.transitConfig.city})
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

            <div className="border-t border-sky-400/15 pt-3 space-y-2">
              <div className="flex items-center gap-2">
                <Bell className="w-5 h-5 text-cyan-400" />
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  Tareas y Avisos
                </h3>
              </div>
              <ul className="space-y-1.5 text-sm text-slate-200">
                {snapshot.tasks
                  .filter((t) => t.status !== 'completed')
                  .slice(0, 3)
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
            <span>Navegación con cruceta D-Pad · Escape para volver</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '¿Qué tengo hoy?', cmd: '¿Qué tengo hoy?' },
              { label: 'Siguiente autobús', cmd: '¿Cuándo pasa el siguiente autobús?' },
              { label: 'Modo Descanso', cmd: 'Activa la rutina Modo Descanso' },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => void onVoiceCommand(btn.cmd)}
                className="rounded-lg border border-sky-400/25 bg-slate-900 px-3 py-1.5 text-xs text-cyan-200 hover:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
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
