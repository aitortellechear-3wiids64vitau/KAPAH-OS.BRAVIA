import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Bus,
  Calendar,
  Check,
  ChevronRight,
  CloudSun,
  Cpu,
  GraduationCap,
  MessageSquare,
  Play,
  Target,
  Timer,
  Tv,
  VolumeX,
  X,
} from 'lucide-react';
import type { KapahSnapshot, TransitLiveStatus, ViewportMode, WeatherSummary } from '../types/kapah';
import { KapahCoreOrb } from './KapahCoreOrb';
import { StatusIndicator } from './StatusIndicator';

interface DashboardViewProps {
  snapshot: KapahSnapshot;
  viewportMode: ViewportMode;
  onNavigate: (tab: string) => void;
  onRefresh: () => Promise<void>;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  snapshot,
  viewportMode,
  onNavigate,
  onRefresh,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [quickPrompt, setQuickPrompt] = useState('');
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [transitLive, setTransitLive] = useState<TransitLiveStatus | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const loadWeatherAndBus = async () => {
      try {
        const [wRes, tRes] = await Promise.all([
          fetch('/api/weather'),
          fetch('/api/transit/status'),
        ]);
        if (wRes.ok) setWeather((await wRes.json()) as WeatherSummary);
        if (tRes.ok) setTransitLive((await tRes.json()) as TransitLiveStatus);
      } catch {
        // Keep honest disconnected state
      }
    };
    void loadWeatherAndBus();
    const poll = window.setInterval(() => void loadWeatherAndBus(), 60_000);
    return () => window.clearInterval(poll);
  }, [snapshot.systemFlags.weatherCity, snapshot.transitConfig.stop_id]);

  const hour = now.getHours();
  const greeting =
    hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';

  const timeFormatted = now.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const dateFormatted = now.toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const toggleTask = async (taskId: number, currentStatus: string) => {
    const next = currentStatus === 'completed' ? 'pending' : 'completed';
    await fetch(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    await onRefresh();
  };

  const toggleReminder = async (remId: number, currentDone: number) => {
    await fetch(`/api/reminders/${remId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_done: currentDone === 0 }),
    });
    await onRefresh();
  };

  const triggerRoutine = async (routineId: number) => {
    await fetch(`/api/routines/${routineId}/trigger`, { method: 'POST' });
    await onRefresh();
  };

  const handleQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPrompt.trim()) {
      onNavigate('brain');
      return;
    }
    sessionStorage.setItem('kapah_pending_prompt', quickPrompt.trim());
    setQuickPrompt('');
    onNavigate('brain');
  };

  const launchQuickTimer = async (minutes: number, label: string) => {
    await fetch('/api/timers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minutes, label }),
    });
    await onRefresh();
  };

  const cancelTimer = async (id: number) => {
    await fetch(`/api/timers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    await onRefresh();
  };

  const formatCountdown = (targetMs: number) => {
    const remSec = Math.max(0, Math.floor((targetMs - now.getTime()) / 1000));
    const hrs = Math.floor(remSec / 3600);
    const mins = Math.floor((remSec % 3600) / 60);
    const secs = remSec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const todayDate = now.toISOString().slice(0, 10);
  const runningTimers = snapshot.timers.filter((t) => t.status === 'running');
  const todayStudySessions = snapshot.studySessions.filter((s) => s.session_date === todayDate);

  const taskCompletionPct =
    snapshot.stats.totalTasks > 0
      ? Math.round((snapshot.stats.completedTasks / snapshot.stats.totalTasks) * 100)
      : 0;

  const isTv = viewportMode === 'tv';

  return (
    <div className="space-y-6">
      {/* Hero HUD Row: Clock, Greeting, Animated Visual Assistant */}
      <section className="hud-panel rounded-2xl p-6 lg:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-300/80 capitalize">
              <span>{dateFormatted}</span>
              <span aria-hidden="true">·</span>
              <span>Modo {snapshot.systemFlags.focusMode}</span>
              {weather && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 normal-case font-mono text-cyan-200 tabular-nums">
                    <CloudSun className="w-3.5 h-3.5 text-cyan-400" />
                    {weather.online && weather.temperatureC !== null
                      ? `${weather.city}: ${Math.round(weather.temperatureC)} °C (${weather.conditionLabel})`
                      : `${weather.city}: sin conexión meteorológica`}
                  </span>
                </>
              )}
              {snapshot.systemFlags.notificationsMuted && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <VolumeX className="w-3.5 h-3.5" /> Silenciado
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-4">
              <span
                className={`font-mono font-semibold tracking-tight text-slate-50 tabular-nums ${
                  isTv ? 'text-5xl lg:text-6xl' : 'text-3xl sm:text-4xl'
                }`}
              >
                {timeFormatted}
              </span>
              <h1
                className={`font-display font-semibold text-cyan-100 text-balance ${
                  isTv ? 'text-3xl lg:text-4xl' : 'text-xl sm:text-2xl'
                }`}
              >
                {greeting}, {snapshot.systemFlags.operatorName}
              </h1>
            </div>

            <p className="text-sm text-slate-300 max-w-xl leading-relaxed">
              Tienes {snapshot.stats.pendingTasks} tarea(s) pendiente(s),{' '}
              {snapshot.stats.activeGoals} objetivo(s) activo(s) y{' '}
              {snapshot.stats.upcomingEventsToday} evento(s) programado(s) para hoy.
            </p>

            <form onSubmit={handleQuickAsk} className="pt-2 flex flex-col sm:flex-row gap-2.5 max-w-xl">
              <input
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder="Pregunta o pide una acción a KAPAH Brain..."
                className="flex-1 rounded-lg border border-sky-400/25 bg-slate-950/70 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                Abrir Asistente
              </button>
            </form>
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-6 border-t lg:border-t-0 border-sky-400/15 pt-4 lg:pt-0">
            <KapahCoreOrb
              state="idle"
              size={isTv ? 'lg' : 'md'}
              onClick={() => onNavigate('brain')}
              label="KAPAH Brain"
            />
          </div>
        </div>

        {/* Real Computed KPI Strip */}
        <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-sky-400/15 pt-5">
          <div>
            <p className="text-xs text-slate-400">Progreso medio de objetivos</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
              {snapshot.stats.avgGoalProgress}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Tareas completadas</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {snapshot.stats.completedTasks} / {snapshot.stats.totalTasks}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Recordatorios activos</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {snapshot.stats.pendingReminders}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Dispositivos conectados en tiempo real</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-sky-300 tabular-nums">
              {snapshot.stats.connectedClients}
            </p>
          </div>
        </div>
      </section>

      {/* Main Grid: Tasks, Calendar, Goals & Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 columns: Tasks + Objectives + Stats Chart */}
        <div className="lg:col-span-7 space-y-6">
          {/* Tasks Panel */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Tareas Prioritarias
                </h2>
              </div>
              <button
                onClick={() => onNavigate('life')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Gestionar <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {snapshot.tasks.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-400">
                No hay tareas registradas. Añade una desde KAPAH Life o pídeselo a KAPAH Brain.
              </div>
            ) : (
              <ul className="divide-y divide-sky-400/10">
                {snapshot.tasks.slice(0, 5).map((task) => {
                  const done = task.status === 'completed';
                  return (
                    <li key={task.id} className="py-3 flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => void toggleTask(task.id, task.status)}
                        className="flex items-start gap-3 text-left group cursor-pointer min-h-[40px]"
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                            done
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                              : 'border-slate-600 group-hover:border-cyan-400'
                          }`}
                        >
                          {done && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div>
                          <p
                            className={`text-sm font-medium ${
                              done ? 'line-through text-slate-500' : 'text-slate-100'
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span>Prioridad {task.priority}</span>
                            {task.due_date && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{task.due_date}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Goals + Real SVG Completion Gauge */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Objetivos y Estadísticas Reales
                </h2>
              </div>
              <button
                onClick={() => onNavigate('life')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Ver todos <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-5 items-center">
              {/* SVG Circular Telemetry Gauge from real task completion */}
              <div className="flex flex-col items-center justify-center py-2">
                <svg viewBox="0 0 120 120" className="w-28 h-28" aria-label="Porcentaje de tareas completadas">
                  <circle
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.14)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="48"
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${(taskCompletionPct / 100) * 301.6} 301.6`}
                    transform="rotate(-90 60 60)"
                  />
                  <text
                    x="60"
                    y="57"
                    textAnchor="middle"
                    className="fill-slate-100 font-mono text-xl font-semibold"
                  >
                    {taskCompletionPct}%
                  </text>
                  <text
                    x="60"
                    y="75"
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px]"
                  >
                    Tareas
                  </text>
                </svg>
              </div>

              <div className="sm:col-span-2 space-y-4">
                {snapshot.goals.length === 0 ? (
                  <p className="text-sm text-slate-400">Sin objetivos creados todavía.</p>
                ) : (
                  snapshot.goals.slice(0, 3).map((goal) => (
                    <div key={goal.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium text-slate-100 truncate">{goal.title}</span>
                        <span className="font-mono text-xs text-cyan-300 tabular-nums shrink-0">
                          {goal.progress}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-800/90 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-300"
                          style={{ width: `${goal.progress}%` }}
                        />
                      </div>
                      <p className="text-xs text-slate-400">
                        {goal.category}
                        {goal.target_date ? ` · Meta ${goal.target_date}` : ''}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          {/* Devices Status Overview */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Estado de Dispositivos
                </h2>
              </div>
              <button
                onClick={() => onNavigate('home')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Control doméstico <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-sky-400/10">
              {snapshot.devices.map((dev) => (
                <div
                  key={dev.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-100">{dev.name}</p>
                    <p className="text-xs text-slate-400">{dev.room} · {dev.status_reason}</p>
                  </div>
                  <StatusIndicator status={dev.integration_status} />
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right 5 columns: Transit, Calendar, Reminders, Quick Routines, Activity */}
        <div className="lg:col-span-5 space-y-6">
          {/* Morning Transit Summary (Stop 5255 · Line 174) */}
          <section className="hud-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Bus className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Autobús {snapshot.transitConfig.favorite_lines || '174'} · Parada {snapshot.transitConfig.stop_id || '5255'}
                </h2>
              </div>
              <button
                onClick={() => onNavigate('transit')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Detalle <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {transitLive && transitLive.departures.length > 0 ? (
              <ul className="divide-y divide-sky-400/10 text-xs">
                {transitLive.departures.slice(0, 3).map((dep, idx) => (
                  <li key={`${dep.line}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-200 truncate">
                      L{dep.line} · {dep.destination}
                    </span>
                    <span className="font-mono text-sm font-semibold text-cyan-300 tabular-nums shrink-0">
                      {dep.isRealtime && dep.estimateMinutes !== null
                        ? `${dep.estimateMinutes} min`
                        : dep.scheduledTime || '--:--'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-slate-300 space-y-1">
                <p>
                  {transitLive?.statusMessage ||
                    `Parada ${snapshot.transitConfig.stop_id || '5255'} (${snapshot.transitConfig.city})`}
                </p>
                <p className="text-slate-400">
                  Salida habitual: <span className="font-mono text-cyan-300">{snapshot.transitConfig.morning_departure_time}</span>
                </p>
              </div>
            )}
          </section>

          {/* Active Timers */}
          <section className="hud-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Timer className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Temporizadores Activos
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void launchQuickTimer(5, 'Temporizador 5 min')}
                  className="rounded border border-sky-400/20 px-2 py-1 text-[11px] font-mono text-cyan-300 hover:border-cyan-400/50 cursor-pointer"
                >
                  +5m
                </button>
                <button
                  type="button"
                  onClick={() => void launchQuickTimer(25, 'Bloque estudio 25 min')}
                  className="rounded border border-sky-400/20 px-2 py-1 text-[11px] font-mono text-cyan-300 hover:border-cyan-400/50 cursor-pointer"
                >
                  +25m
                </button>
              </div>
            </div>

            {runningTimers.length === 0 ? (
              <p className="text-xs text-slate-400 py-1">
                Sin temporizadores activos. Lánzalo por voz («Kapah, pon un temporizador de 10 minutos») o arriba.
              </p>
            ) : (
              <ul className="divide-y divide-sky-400/10">
                {runningTimers.map((timer) => (
                  <li key={timer.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-sm text-slate-200 truncate">{timer.label}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-base font-semibold text-cyan-300 tabular-nums">
                        {formatCountdown(timer.target_epoch_ms)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void cancelTimer(timer.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label={`Cancelar ${timer.label}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Study Plan Today Summary */}
          <section className="hud-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Estudio de Hoy
                </h2>
              </div>
              <button
                onClick={() => onNavigate('study')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Planificador <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {todayStudySessions.length === 0 ? (
              <p className="text-xs text-slate-400">
                No tienes sesiones programadas para hoy. Añade un examen en Plan Estudio para generar reparto diario.
              </p>
            ) : (
              <ul className="divide-y divide-sky-400/10 text-xs">
                {todayStudySessions.slice(0, 3).map((ses) => (
                  <li key={ses.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${ses.status === 'completed' ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                        {ses.topic}
                      </p>
                      <p className="text-slate-400">{ses.subject}</p>
                    </div>
                    <span className="font-mono text-cyan-300 tabular-nums shrink-0">
                      {ses.duration_minutes} min
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Calendar Panel */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Calendario
                </h2>
              </div>
              <button
                onClick={() => onNavigate('life')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer whitespace-nowrap"
              >
                Agenda / Apple <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {snapshot.calendarEvents.length === 0 ? (
              <p className="py-6 text-sm text-slate-400">No hay eventos en agenda.</p>
            ) : (
              <ul className="divide-y divide-sky-400/10">
                {snapshot.calendarEvents.slice(0, 4).map((ev) => (
                  <li key={ev.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-100">{ev.title}</span>
                      {ev.is_demo === 1 && (
                        <span className="text-[11px] font-mono text-amber-300 shrink-0">
                          Demo
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 font-mono">
                      {ev.start_time.replace('T', ' ').slice(0, 16)}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Reminders */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Recordatorios
                </h2>
              </div>
              <button
                onClick={() => onNavigate('life')}
                className="text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                Añadir
              </button>
            </div>
            <ul className="divide-y divide-sky-400/10">
              {snapshot.reminders.slice(0, 4).map((rem) => (
                <li key={rem.id} className="py-2.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void toggleReminder(rem.id, rem.is_done)}
                    className="flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`h-4 w-4 rounded border flex items-center justify-center ${
                        rem.is_done
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300'
                          : 'border-slate-600'
                      }`}
                    >
                      {rem.is_done === 1 && <Check className="w-3 h-3" />}
                    </span>
                    <span
                      className={`text-sm ${
                        rem.is_done ? 'line-through text-slate-500' : 'text-slate-200'
                      }`}
                    >
                      {rem.title}
                    </span>
                  </button>
                  <span className="text-xs text-slate-400 shrink-0">
                    {rem.trigger_type === 'presence' ? 'Presencia' : 'Hora'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Quick Routines */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <div className="flex items-center gap-2">
                <Tv className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Rutinas Rápidas
                </h2>
              </div>
              <button
                onClick={() => onNavigate('home')}
                className="text-xs font-medium text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                Configurar
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {snapshot.routines.slice(0, 3).map((routine) => (
                <div
                  key={routine.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-sky-400/15 bg-slate-950/45 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">{routine.name}</p>
                    <p className="text-xs text-slate-400 truncate">{routine.trigger_label}</p>
                  </div>
                  <button
                    onClick={() => void triggerRoutine(routine.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    Ejecutar
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Recent Activity */}
          <section className="hud-panel rounded-2xl p-5">
            <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Actividad Reciente
              </h2>
            </div>
            <ul className="divide-y divide-sky-400/10 max-h-60 overflow-y-auto">
              {snapshot.activities.slice(0, 6).map((act) => (
                <li key={act.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-cyan-300">{act.module}</span>
                    <span className="font-mono text-slate-500">
                      {act.created_at.slice(11, 19)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-200 mt-0.5">{act.action}</p>
                  {act.detail && <p className="text-xs text-slate-400 truncate">{act.detail}</p>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
