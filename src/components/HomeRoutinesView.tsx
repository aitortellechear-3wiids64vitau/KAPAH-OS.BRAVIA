import React, { useState } from 'react';
import { Clock, Home, Play, Plus, Power, RefreshCw, Save, Speaker, Tv, Volume2, Workflow } from 'lucide-react';
import type { KapahSnapshot, RoutineAction } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface HomeRoutinesViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
}

export const HomeRoutinesView: React.FC<HomeRoutinesViewProps> = ({ snapshot, onRefresh }) => {
  const bravia = snapshot.devices.find((d) => d.slug === 'sony-bravia-kd32w800');
  const [braviaVolume, setBraviaVolume] = useState<number>(bravia?.volume ?? 24);
  const [braviaFeedback, setBraviaFeedback] = useState<string | null>(null);

  const [schedEnabled, setSchedEnabled] = useState<boolean>(
    snapshot.braviaSchedule.enabled === 1
  );
  const [schedOnTime, setSchedOnTime] = useState<string>(
    snapshot.braviaSchedule.power_on_time || '07:15'
  );
  const [schedOffTime, setSchedOffTime] = useState<string>(
    snapshot.braviaSchedule.power_off_time || '08:00'
  );
  const [schedWeekdaysOnly, setSchedWeekdaysOnly] = useState<boolean>(
    snapshot.braviaSchedule.weekdays_only === 1
  );
  const [schedMac, setSchedMac] = useState<string>(
    snapshot.braviaSchedule.mac_address || ''
  );
  const [schedFeedback, setSchedFeedback] = useState<string | null>(null);

  const [haEntities, setHaEntities] = useState<
    Array<{ entity_id: string; state: string; friendly_name?: string }>
  >([]);
  const [haMessage, setHaMessage] = useState<string | null>(null);
  const [haLoading, setHaLoading] = useState(false);

  const [routineReport, setRoutineReport] = useState<{
    routineName: string;
    results: Array<{ label: string; status: string; detail: string }>;
  } | null>(null);

  const [newRoutineName, setNewRoutineName] = useState('');
  const [newRoutineTrigger, setNewRoutineTrigger] = useState('Manual');
  const [newRoutineAction, setNewRoutineAction] = useState<RoutineAction['type']>('mute_kapah');

  const sendBraviaCommand = async (payload: {
    action: 'power_on' | 'power_off' | 'set_volume' | 'set_input';
    volume?: number;
    inputUri?: string;
  }) => {
    const res = await fetch('/api/devices/bravia/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { ok: boolean; message: string };
    setBraviaFeedback(data.message);
    await onRefresh();
  };

  const saveBraviaSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedFeedback(null);
    const res = await fetch('/api/bravia/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: schedEnabled,
        power_on_time: schedOnTime,
        power_off_time: schedOffTime,
        weekdays_only: schedWeekdaysOnly,
        mac_address: schedMac.trim(),
      }),
    });
    if (res.ok) {
      setSchedFeedback('Programación automática de Sony Bravia guardada en el servidor cloud.');
      await onRefresh();
    }
  };

  const testBraviaScheduleAction = async (action: 'power_on' | 'power_off') => {
    setSchedFeedback(null);
    const res = await fetch('/api/bravia/test-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const data = (await res.json()) as { summary?: string };
    setSchedFeedback(data.summary || 'Prueba ejecutada.');
    await onRefresh();
  };

  const fetchHomeAssistant = async () => {
    setHaLoading(true);
    try {
      const res = await fetch('/api/integrations/home-assistant/states');
      const data = (await res.json()) as {
        configured: boolean;
        entities: Array<{ entity_id: string; state: string; friendly_name?: string }>;
        error?: string;
      };
      setHaEntities(data.entities || []);
      setHaMessage(
        data.error ||
          `Home Assistant conectado: ${data.entities.length} entidad(es) obtenida(s).`
      );
    } finally {
      setHaLoading(false);
    }
  };

  const toggleRoutine = async (id: number, currentEnabled: number) => {
    await fetch(`/api/routines/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_enabled: currentEnabled === 0 }),
    });
    await onRefresh();
  };

  const runRoutine = async (id: number) => {
    const res = await fetch(`/api/routines/${id}/trigger`, { method: 'POST' });
    const data = await res.json();
    setRoutineReport(data);
    await onRefresh();
  };

  const createRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutineName.trim()) return;
    const actionMap: Record<RoutineAction['type'], string> = {
      bravia_power_off: 'Apagar Sony Bravia KD-32W800',
      bravia_power_on: 'Encender Sony Bravia KD-32W800',
      mute_kapah: 'Silenciar notificaciones de KAPAH',
      unmute_kapah: 'Reactivar notificaciones de KAPAH',
      prepare_tomorrow_summary: 'Preparar resumen del día siguiente',
      check_presence: 'Consultar presencia local',
      show_dashboard_tasks: 'Mostrar dashboard y tareas pendientes',
      ha_service: 'Ejecutar servicio en Home Assistant',
    };
    await fetch('/api/routines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newRoutineName.trim(),
        trigger_type: 'manual',
        trigger_label: newRoutineTrigger,
        actions: [{ type: newRoutineAction, label: actionMap[newRoutineAction] }],
      }),
    });
    setNewRoutineName('');
    await onRefresh();
  };

  const toggleMuteFlag = async () => {
    await fetch('/api/system/flags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationsMuted: !snapshot.systemFlags.notificationsMuted }),
    });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sony Bravia KD-32W800 Control Panel */}
        <section className="lg:col-span-6 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
            <div className="flex items-center gap-2">
              <Tv className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Sony Bravia KD-32W800
              </h2>
            </div>
            <StatusIndicator
              status={bravia?.integration_status || 'PENDIENTE DE CONFIGURACIÓN'}
            />
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            {bravia?.status_reason}
          </p>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void sendBraviaCommand({ action: 'power_on' })}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" /> Encender TV
            </button>
            <button
              type="button"
              onClick={() => void sendBraviaCommand({ action: 'power_off' })}
              className="inline-flex items-center gap-2 rounded-lg border border-sky-400/25 bg-slate-900/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-rose-400/50 cursor-pointer"
            >
              <Power className="w-3.5 h-3.5 text-rose-400" /> Apagar TV
            </button>
          </div>

          <div className="space-y-2 border-t border-sky-400/15 pt-3">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> Volumen Bravia
              </span>
              <span className="font-mono text-cyan-300 tabular-nums">{braviaVolume}</span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={60}
                value={braviaVolume}
                onChange={(e) => setBraviaVolume(Number(e.target.value))}
                className="flex-1 accent-cyan-400 cursor-pointer"
              />
              <button
                type="button"
                onClick={() =>
                  void sendBraviaCommand({ action: 'set_volume', volume: braviaVolume })
                }
                className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
              >
                Aplicar
              </button>
            </div>
          </div>

          <div className="space-y-2 border-t border-sky-400/15 pt-3">
            <p className="text-xs text-slate-400">Fuente HDMI</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'HDMI 1 (MacBook)', uri: 'extInput:hdmi?port=1' },
                { label: 'HDMI 2 (Xbox Series S)', uri: 'extInput:hdmi?port=2' },
                { label: 'HDMI 3', uri: 'extInput:hdmi?port=3' },
              ].map((src) => (
                <button
                  key={src.uri}
                  type="button"
                  onClick={() =>
                    void sendBraviaCommand({ action: 'set_input', inputUri: src.uri })
                  }
                  className="rounded-lg border border-sky-400/20 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>

          {braviaFeedback && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-950/35 px-3 py-2 text-xs text-amber-200">
              {braviaFeedback}
            </p>
          )}

          {/* Mon-Fri 07:15 ON / 08:00 OFF Automatic Power Schedule */}
          <form
            onSubmit={saveBraviaSchedule}
            className="space-y-3 border-t border-sky-400/15 pt-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-cyan-200">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                Automatización Matinal (Lunes a Viernes)
              </span>
              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={schedEnabled}
                  onChange={(e) => setSchedEnabled(e.target.checked)}
                  className="accent-cyan-400"
                />
                Activa
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400">Encender a las</span>
                <input
                  type="time"
                  value={schedOnTime}
                  onChange={(e) => setSchedOnTime(e.target.value)}
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-1.5 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Apagar a las</span>
                <input
                  type="time"
                  value={schedOffTime}
                  onChange={(e) => setSchedOffTime(e.target.value)}
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-1.5 font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">MAC Wake-on-LAN (opcional)</span>
                <input
                  type="text"
                  value={schedMac}
                  onChange={(e) => setSchedMac(e.target.value)}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-1.5 font-mono text-slate-100"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={schedWeekdaysOnly}
                onChange={(e) => setSchedWeekdaysOnly(e.target.checked)}
                className="accent-cyan-400"
              />
              Solo lunes a viernes (omitir sábado y domingo)
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Guardar horario
                </button>
                <button
                  type="button"
                  onClick={() => void testBraviaScheduleAction('power_on')}
                  className="rounded-lg border border-sky-400/25 px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  Probar encendido
                </button>
                <button
                  type="button"
                  onClick={() => void testBraviaScheduleAction('power_off')}
                  className="rounded-lg border border-sky-400/25 px-2.5 py-1.5 text-xs text-slate-200 hover:border-rose-400/50 cursor-pointer"
                >
                  Probar apagado
                </button>
              </div>
            </div>

            {snapshot.braviaSchedule.last_run_summary && (
              <p className="text-[11px] text-slate-400">
                Última acción: {snapshot.braviaSchedule.last_run_summary}
              </p>
            )}

            {schedFeedback && (
              <p className="text-xs text-cyan-200">{schedFeedback}</p>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Nota técnica Sony Bravia KD-32W800: para encender desde reposo completo requiere «Inicio Remoto» (Wake-on-LAN) activado en Ajustes de Red del televisor, o bien un bridge HDMI-CEC / enchufe inteligente en la misma red local que alcance el servidor o Home Assistant.
            </p>
          </form>
        </section>

        {/* Home Assistant + Echo Dot 4 */}
        <section className="lg:col-span-6 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
            <div className="flex items-center gap-2">
              <Home className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-semibold text-slate-100">
                Home Assistant y Amazon Echo Dot 4
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void fetchHomeAssistant()}
              disabled={haLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${haLoading ? 'animate-spin' : ''}`} />
              Consultar entidades
            </button>
          </div>

          <div className="space-y-2.5 rounded-lg border border-sky-400/15 bg-slate-950/50 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Speaker className="w-4 h-4 text-cyan-400" />
                <div>
                  <p className="text-sm font-medium text-slate-100">Amazon Echo Dot 4 (Alexa Oficial)</p>
                  <p className="text-xs text-slate-400">
                    Conserva firmware oficial intacto. Skill ASK en <code className="font-mono text-cyan-300">/api/integrations/alexa/skill</code>
                  </p>
                </div>
              </div>
              <StatusIndicator status="PENDIENTE DE CONFIGURACIÓN" />
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Comandos preparados: «Alexa, activa KAPAH», «Alexa, activa modo descanso» y «Alexa, consulta mi rutina». El micrófono del Echo Dot no se usa como micrófono genérico externo.
            </p>
          </div>

          {haMessage && (
            <p className="rounded-lg border border-sky-400/20 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              {haMessage}
            </p>
          )}

          {haEntities.length > 0 && (
            <ul className="divide-y divide-sky-400/10 max-h-48 overflow-y-auto">
              {haEntities.map((ent) => (
                <li key={ent.entity_id} className="py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-200 truncate">
                    {ent.friendly_name || ent.entity_id}
                  </span>
                  <span className="font-mono text-cyan-300">{ent.state}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-sky-400/15 pt-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-200">
                Notificaciones de KAPAH ({snapshot.systemFlags.focusMode})
              </p>
              <p className="text-xs text-slate-400">
                {snapshot.systemFlags.notificationsMuted
                  ? 'Silenciadas actualmente'
                  : 'Activas'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void toggleMuteFlag()}
              className="rounded-lg border border-sky-400/25 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 cursor-pointer"
            >
              {snapshot.systemFlags.notificationsMuted ? 'Reactivar avisos' : 'Silenciar avisos'}
            </button>
          </div>
        </section>
      </div>

      {/* Sistema de Rutinas */}
      <section className="hud-panel rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <Workflow className="w-4 h-4 text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Sistema de Rutinas y Automatizaciones
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Modo activo: {snapshot.systemFlags.focusMode}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {snapshot.routines.map((routine) => (
            <div
              key={routine.id}
              className="rounded-xl border border-sky-400/20 bg-slate-950/60 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    {routine.name}
                  </h3>
                  <p className="text-xs text-cyan-300/80 mt-0.5">{routine.trigger_label}</p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routine.is_enabled === 1}
                    onChange={() => void toggleRoutine(routine.id, routine.is_enabled)}
                    className="accent-cyan-400"
                  />
                  Activa
                </label>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed">{routine.description}</p>

              <ul className="space-y-1 text-xs text-slate-300 border-t border-sky-400/10 pt-2.5">
                {routine.actions.map((act, idx) => (
                  <li key={`${routine.id}-${idx}`}>
                    {idx + 1}. {act.label}
                  </li>
                ))}
              </ul>

              <div className="flex items-center justify-between gap-2 pt-2">
                <span className="text-[11px] font-mono text-slate-500">
                  {routine.last_triggered_at
                    ? `Última ejecución: ${routine.last_triggered_at.slice(0, 16).replace('T', ' ')}`
                    : 'Sin ejecuciones previas'}
                </span>
                <button
                  type="button"
                  onClick={() => void runRoutine(routine.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                >
                  <Play className="w-3 h-3" /> Probar ahora
                </button>
              </div>
            </div>
          ))}
        </div>

        {routineReport && (
          <div className="rounded-xl border border-cyan-400/35 bg-slate-950/85 p-4 space-y-2">
            <p className="text-sm font-medium text-cyan-200">
              Resultado de rutina: {routineReport.routineName}
            </p>
            <ul className="space-y-1.5 text-xs">
              {routineReport.results.map((r, i) => (
                <li key={i} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-200">{r.label}</span>
                  <span
                    className={
                      r.status === 'ejecutado' ? 'text-emerald-400' : 'text-amber-300'
                    }
                  >
                    {r.detail}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Add Custom Routine */}
        <form
          onSubmit={createRoutine}
          className="border-t border-sky-400/15 pt-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <input
            type="text"
            value={newRoutineName}
            onChange={(e) => setNewRoutineName(e.target.value)}
            placeholder="Nombre de nueva rutina..."
            className="sm:col-span-4 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="text"
            value={newRoutineTrigger}
            onChange={(e) => setNewRoutineTrigger(e.target.value)}
            placeholder="Disparador (ej: Al empezar a trabajar)"
            className="sm:col-span-4 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-slate-100"
          />
          <select
            value={newRoutineAction}
            onChange={(e) => setNewRoutineAction(e.target.value as RoutineAction['type'])}
            className="sm:col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-xs text-slate-200"
          >
            <option value="mute_kapah">Silenciar KAPAH</option>
            <option value="unmute_kapah">Reactivar KAPAH</option>
            <option value="bravia_power_off">Apagar Sony Bravia</option>
            <option value="bravia_power_on">Encender Sony Bravia</option>
            <option value="prepare_tomorrow_summary">Resumen de mañana</option>
            <option value="show_dashboard_tasks">Mostrar tareas</option>
          </select>
          <button
            type="submit"
            className="sm:col-span-1 inline-flex items-center justify-center rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            aria-label="Crear rutina"
          >
            <Plus className="w-4 h-4" />
          </button>
        </form>
      </section>
    </div>
  );
};
