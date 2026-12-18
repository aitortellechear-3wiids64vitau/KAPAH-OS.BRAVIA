import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bus, Clock, MapPin, Plus, RefreshCw, Save, Trash2, Volume2 } from 'lucide-react';
import type { KapahSnapshot, TransitLiveStatus } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface TransitViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
  onSpeakText?: (text: string) => Promise<void>;
}

export const TransitView: React.FC<TransitViewProps> = ({
  snapshot,
  onRefresh,
  onSpeakText,
}) => {
  const [live, setLive] = useState<TransitLiveStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const [city, setCity] = useState(snapshot.transitConfig.city || 'Madrid');
  const [provider, setProvider] = useState<'emt_madrid' | 'gtfs_feed' | 'manual_schedule'>(
    snapshot.transitConfig.provider || 'emt_madrid'
  );
  const [stopId, setStopId] = useState(snapshot.transitConfig.stop_id || '5255');
  const [stopName, setStopName] = useState(
    snapshot.transitConfig.stop_name || 'Parada 5255 · Línea 174'
  );
  const [favLines, setFavLines] = useState(snapshot.transitConfig.favorite_lines || '174');
  const [destination, setDestination] = useState(snapshot.transitConfig.destination || '');
  const [morningTime, setMorningTime] = useState(
    snapshot.transitConfig.morning_departure_time || '07:15'
  );
  const [gtfsUrl, setGtfsUrl] = useState(snapshot.transitConfig.gtfs_url || '');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [schedLine, setSchedLine] = useState('');
  const [schedDest, setSchedDest] = useState('');
  const [schedTime, setSchedTime] = useState('08:15');

  const loadLiveStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/transit/status');
      if (res.ok) {
        const data = (await res.json()) as TransitLiveStatus;
        setLive(data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLiveStatus();
  }, [loadLiveStatus]);

  const saveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    const res = await fetch('/api/transit/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city,
        provider,
        stop_id: stopId,
        stop_name: stopName,
        favorite_lines: favLines,
        destination,
        morning_departure_time: morningTime,
        gtfs_url: gtfsUrl,
      }),
    });
    if (res.ok) {
      setSavedNotice('Configuración de transporte guardada en SQLite.');
      await onRefresh();
      await loadLiveStatus();
    }
  };

  const addSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedLine.trim() || !schedTime) return;
    await fetch('/api/transit/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stop_id: stopId,
        line: schedLine.trim(),
        destination: schedDest.trim() || destination || 'Centro',
        scheduled_time: schedTime,
      }),
    });
    setSchedLine('');
    setSchedDest('');
    await onRefresh();
    await loadLiveStatus();
  };

  const deleteSchedule = async (id: number) => {
    await fetch(`/api/transit/schedules/${id}`, { method: 'DELETE' });
    await onRefresh();
    await loadLiveStatus();
  };

  const buildMorningSpeech = (): string => {
    if (!live || live.departures.length === 0) {
      return `Buenos días, ${snapshot.systemFlags.operatorName}. Tu parada habitual aún no tiene salidas disponibles. Revisa la configuración de KAPAH Transit.`;
    }
    const first = live.departures[0];
    if (first.isRealtime && first.estimateMinutes !== null) {
      return `Buenos días, ${snapshot.systemFlags.operatorName}. Tu próximo autobús sale en ${first.estimateMinutes} minutos. La línea ${first.line} y la parada están indicadas en pantalla.`;
    }
    return `Buenos días, ${snapshot.systemFlags.operatorName}. Sin conexión en tiempo real; el horario programado para la línea ${first.line} es a las ${first.scheduledTime}.`;
  };

  return (
    <div className="space-y-6">
      {/* Live Morning Transit Board */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2.5">
            <Bus className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                KAPAH Transit · Próximas Salidas ({city})
              </h2>
              <p className="text-xs text-slate-400">
                {stopName || `Parada ${stopId || '5255'}`} · Línea {favLines || '174'} · Hora habitual{' '}
                <span className="font-mono tabular-nums">{morningTime}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {live && <StatusIndicator status={live.status} />}
            {onSpeakText && (
              <button
                type="button"
                onClick={() => void onSpeakText(buildMorningSpeech())}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" /> ¿Cuánto le falta al 174?
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadLiveStatus()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualizar
            </button>
          </div>
        </div>

        {live && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/20 bg-slate-950/60 px-3.5 py-2.5 text-xs text-slate-300">
            <span>{live.statusMessage}</span>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
              Última consulta: {live.lastCheckedAt.slice(11, 19)} UTC
            </span>
          </div>
        )}

        {live && live.incidents.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 space-y-1 text-xs text-amber-200">
            <p className="font-medium flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> Incidencias o retrasos detectados
            </p>
            {live.incidents.map((inc, i) => (
              <p key={i}>· {inc}</p>
            ))}
          </div>
        )}

        {!live || live.departures.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-400">
            No hay salidas disponibles todavía. Configura tu parada y credenciales oficiales (o añade horarios programados debajo).
          </div>
        ) : (
          <div className="divide-y divide-sky-400/10">
            {live.departures.map((dep, idx) => (
              <div
                key={`${dep.line}-${idx}`}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-base font-bold text-cyan-300 w-14">
                    L{dep.line}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-slate-100">{dep.destination}</p>
                    <p className="text-xs text-slate-400">
                      {dep.sourceLabel}
                      {dep.distanceMeters ? ` · a ${dep.distanceMeters} m` : ''}
                    </p>
                  </div>
                </div>
                <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                  {dep.isRealtime && dep.estimateMinutes !== null
                    ? `${dep.estimateMinutes} min`
                    : dep.scheduledTime || '--:--'}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Configuration Form */}
        <section className="lg:col-span-7 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <MapPin className="w-4 h-4 text-cyan-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Configuración de Parada y Red Oficial
            </h3>
          </div>

          <form onSubmit={saveConfig} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Ciudad</span>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Fuente de datos</span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as typeof provider)}
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100"
              >
                <option value="emt_madrid">EMT Madrid (API oficial MobilityLabs v2)</option>
                <option value="gtfs_feed">GTFS / GTFS-RT compatible</option>
                <option value="manual_schedule">Solo horarios programados locales</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Código de parada (ej. EMT Madrid)</span>
              <input
                type="text"
                value={stopId}
                onChange={(e) => setStopId(e.target.value)}
                placeholder="Ej: 72"
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Nombre descriptivo de parada</span>
              <input
                type="text"
                value={stopName}
                onChange={(e) => setStopName(e.target.value)}
                placeholder="Ej: Av. América / Intercambiador"
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Líneas favoritas (separadas por coma)</span>
              <input
                type="text"
                value={favLines}
                onChange={(e) => setFavLines(e.target.value)}
                placeholder="Ej: 12, 29, C1"
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Destino habitual</span>
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Ej: Moncloa / Sol"
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Hora habitual de salida matinal</span>
              <input
                type="time"
                value={morningTime}
                onChange={(e) => setMorningTime(e.target.value)}
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">URL GTFS opcional (otras ciudades)</span>
              <input
                type="url"
                value={gtfsUrl}
                onChange={(e) => setGtfsUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-slate-100"
              />
            </label>

            <div className="sm:col-span-2 flex items-center justify-between gap-3 pt-2">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Guardar configuración
              </button>
              {savedNotice && <span className="text-emerald-400">{savedNotice}</span>}
            </div>
          </form>

          <div className="border-t border-sky-400/15 pt-3 text-xs text-slate-400 space-y-1">
            <p className="font-medium text-cyan-200">Requisitos EMT Madrid (API oficial):</p>
            <p>
              Regístrate en <code className="font-mono text-slate-200">openapi.emtmadrid.es</code>, crea una aplicación para obtener <code className="font-mono text-cyan-300">EMT_CLIENT_ID</code> y <code className="font-mono text-cyan-300">EMT_PASS_KEY</code>, y añádelos al archivo <code className="font-mono text-slate-200">.env</code> del servidor.
            </p>
          </div>
        </section>

        {/* Scheduled Fallback Timetable */}
        <section className="lg:col-span-5 hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <Clock className="w-4 h-4 text-cyan-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Horarios Programados (Sin tiempo real)
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            Útil cuando no hay credenciales de tiempo real o en líneas sin telemetría. KAPAH siempre indicará que son horarios programados.
          </p>

          <form onSubmit={addSchedule} className="grid grid-cols-12 gap-2 text-xs">
            <input
              type="text"
              value={schedLine}
              onChange={(e) => setSchedLine(e.target.value)}
              placeholder="Línea"
              className="col-span-3 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-slate-100 font-mono"
            />
            <input
              type="text"
              value={schedDest}
              onChange={(e) => setSchedDest(e.target.value)}
              placeholder="Destino"
              className="col-span-5 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2.5 py-2 text-slate-100"
            />
            <input
              type="time"
              value={schedTime}
              onChange={(e) => setSchedTime(e.target.value)}
              className="col-span-4 rounded-lg border border-sky-400/20 bg-slate-950/70 px-2 py-2 text-slate-100 font-mono"
            />
            <button
              type="submit"
              className="col-span-12 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Añadir salida programada
            </button>
          </form>

          <ul className="divide-y divide-sky-400/10 max-h-56 overflow-y-auto text-xs">
            {snapshot.transitSchedules.map((s) => (
              <li key={s.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-cyan-300 mr-2">L{s.line}</span>
                  <span className="text-slate-200">{s.destination}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-300">{s.scheduled_time}</span>
                  <button
                    type="button"
                    onClick={() => void deleteSchedule(s.id)}
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
