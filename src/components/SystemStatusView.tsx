import React, { useCallback, useEffect, useState } from 'react';
import { Check, Laptop, Layers, RefreshCw, ScrollText, ShieldCheck, Sparkles, Terminal } from 'lucide-react';
import type { ActivityLog, AiCapabilitiesStatus, FreeAiProviderId, KapahSnapshot } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface SystemStatusViewProps {
  snapshot: KapahSnapshot;
  onRefresh?: () => Promise<void>;
}

type LogFilter = 'all' | 'error' | 'warn' | 'info';

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({ snapshot, onRefresh }) => {
  const [aiStatus, setAiStatus] = useState<AiCapabilitiesStatus | null>(null);
  const [aiProvider, setAiProvider] = useState<FreeAiProviderId>(
    snapshot.systemFlags.aiProvider
  );
  const [aiModel, setAiModel] = useState(snapshot.systemFlags.aiModel);
  const [briefTvReplies, setBriefTvReplies] = useState(snapshot.systemFlags.briefTvReplies);
  const [rememberPreferences, setRememberPreferences] = useState(
    snapshot.systemFlags.rememberPreferences
  );
  const [weatherCity, setWeatherCity] = useState(snapshot.systemFlags.weatherCity);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [logs, setLogs] = useState<ActivityLog[]>(snapshot.activities);
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [logsLoading, setLogsLoading] = useState(false);

  const loadLogs = useCallback(async (levelFilter: LogFilter) => {
    setLogsLoading(true);
    try {
      const res = await fetch(`/api/logs?level=${levelFilter}&limit=80`);
      if (res.ok) {
        const data = (await res.json()) as { logs: ActivityLog[] };
        setLogs(data.logs);
      }
    } catch {
      // Handled cleanly
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs(logFilter);
  }, [loadLogs, logFilter]);

  const loadAiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status');
      if (res.ok) {
        const data = (await res.json()) as AiCapabilitiesStatus;
        setAiStatus(data);
      }
    } catch {
      // Handled cleanly
    }
  }, []);

  useEffect(() => {
    void loadAiStatus();
  }, [loadAiStatus, snapshot.systemFlags.aiProvider, snapshot.systemFlags.aiModel]);

  const activeProviderMeta = aiStatus?.providers.find((p) => p.id === aiProvider);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch('/api/system/flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          aiProvider,
          aiModel,
          briefTvReplies,
          rememberPreferences,
          weatherCity,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      if (onRefresh) await onRefresh();
      await loadAiStatus();
      setSaveMessage('Preferencias de IA gratuita y clima guardadas en SQLite.');
    } catch (err) {
      setSaveMessage(
        err instanceof Error ? err.message : 'No se pudieron guardar las preferencias.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                IA Gratuita Sin Tarjeta y Respaldo Automático
              </h2>
              <p className="text-xs text-slate-400">
                Claves exclusivamente en variables de entorno del servidor (.env). Sin facturación ni tarjetas registradas.
              </p>
            </div>
          </div>
          {activeProviderMeta && (
            <span
              className={`text-xs font-mono tabular-nums ${
                activeProviderMeta.configured ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {activeProviderMeta.configured
                ? `${activeProviderMeta.name}: clave activa en servidor`
                : `${activeProviderMeta.name}: falta variable en .env`}
            </span>
          )}
        </div>

        {aiStatus && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/25 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>{aiStatus.economicGuardNote}</span>
            </div>
            <span className="font-mono tabular-nums text-slate-300">
              Resúmenes activos: {aiStatus.summaryInfo.summarizedCount} turnos compactados
            </span>
          </div>
        )}

        <form onSubmit={handleSavePreferences} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium" htmlFor="kapah-ai-provider">
              Proveedor principal gratuito (auto-conmuta si alcanza cuota)
            </label>
            <select
              id="kapah-ai-provider"
              value={aiProvider}
              onChange={(e) => {
                const next = e.target.value as FreeAiProviderId;
                setAiProvider(next);
                const firstModel = aiStatus?.providers.find((p) => p.id === next)?.models[0];
                if (firstModel) setAiModel(firstModel);
              }}
              className="w-full rounded-lg border border-sky-400/25 bg-slate-950/80 px-3 py-2 text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="groq">Groq Free Tier (Principal · GROQ_API_KEY)</option>
              <option value="gemini">Google Gemini Free (Multimodal · GEMINI_API_KEY)</option>
              <option value="openrouter">OpenRouter :free (OPENROUTER_API_KEY)</option>
              <option value="mistral">Mistral Studio Free Mode (MISTRAL_API_KEY)</option>
            </select>
            {activeProviderMeta && (
              <p className="text-[11px] text-slate-400">
                {activeProviderMeta.freeTierInfo} · {activeProviderMeta.rateLimits}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium" htmlFor="kapah-ai-model">
              Modelo gratuito verificado
            </label>
            <input
              id="kapah-ai-model"
              type="text"
              list="kapah-model-suggestions"
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              className="w-full rounded-lg border border-sky-400/25 bg-slate-950/80 px-3 py-2 font-mono text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
            <datalist id="kapah-model-suggestions">
              {(activeProviderMeta?.models || []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <p className="text-[11px] text-slate-400">
              Cualquier modelo de pago o sin etiqueta gratuita es rechazado automáticamente por el servidor.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium" htmlFor="kapah-weather-city">
              Ciudad meteorológica (Open-Meteo sin API key)
            </label>
            <input
              id="kapah-weather-city"
              type="text"
              value={weatherCity}
              onChange={(e) => setWeatherCity(e.target.value)}
              placeholder="Madrid"
              className="w-full rounded-lg border border-sky-400/25 bg-slate-950/80 px-3 py-2 text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="space-y-2.5 flex flex-col justify-end">
            <label className="flex items-center gap-2.5 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={briefTvReplies}
                onChange={(e) => setBriefTvReplies(e.target.checked)}
                className="rounded border-sky-400/40 bg-slate-950"
              />
              <span>Respuestas breves optimizadas para televisión (Sony Bravia)</span>
            </label>

            <label className="flex items-center gap-2.5 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberPreferences}
                onChange={(e) => setRememberPreferences(e.target.checked)}
                className="rounded border-sky-400/40 bg-slate-950"
              />
              <span>Recordar preferencias autorizadas del usuario entre sesiones</span>
            </label>
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
            {saveMessage ? (
              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                <Check className="w-3.5 h-3.5" /> {saveMessage}
              </span>
            ) : (
              <span className="text-slate-500">
                Sincronizado con Web, Android TV, macOS e iOS mediante SQLite.
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Guardando...' : 'Guardar preferencias'}
            </button>
          </div>
        </form>

        {aiStatus && (
          <div className="overflow-x-auto border-t border-sky-400/15 pt-3">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-sky-400/15 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Proveedor gratuito</th>
                  <th className="py-2 pr-3 font-medium">Límites verificados (0 €)</th>
                  <th className="py-2 pr-3 font-medium">Clave .env</th>
                  <th className="py-2 pr-3 font-medium text-right">Peticiones hoy</th>
                  <th className="py-2 font-medium">Estado / Respaldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/10">
                {aiStatus.providers.map((p) => (
                  <tr key={p.id} className="align-top">
                    <td className="py-2.5 pr-3 font-medium text-slate-100 whitespace-nowrap">
                      {p.name}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-300">
                      {p.rateLimits}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className={p.configured ? 'text-emerald-300' : 'text-slate-400'}>
                        {p.configured ? 'Configurada' : 'Sin configurar'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-300">
                      {p.requestsToday}
                    </td>
                    <td className="py-2.5 text-slate-300">
                      {p.cooldownUntil ? (
                        <span className="text-amber-300 font-mono tabular-nums">
                          En pausa hasta {p.cooldownUntil.slice(11, 19)} UTC
                        </span>
                      ) : p.id === aiStatus.activeProvider ? (
                        <span className="text-cyan-300">Principal activo</span>
                      ) : (
                        <span className="text-slate-400">Disponible en respaldo</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Honest Integration Matrix */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
          <Layers className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-100">
              Estado Real de Integraciones y Módulos
            </h2>
            <p className="text-xs text-slate-400">
              Cada módulo refleja su estado real de conectividad sin simular integraciones no configuradas.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-sky-400/15 text-xs text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Módulo</th>
                <th className="py-2.5 pr-4 font-medium">Categoría</th>
                <th className="py-2.5 pr-4 font-medium">Estado</th>
                <th className="py-2.5 font-medium">Detalle y Requisitos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sky-400/10 text-xs">
              {snapshot.integrations.map((mod) => (
                <tr key={mod.id} className="align-top">
                  <td className="py-3 pr-4 font-medium text-slate-100 whitespace-nowrap">
                    {mod.name}
                  </td>
                  <td className="py-3 pr-4 text-slate-400 whitespace-nowrap">{mod.category}</td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <StatusIndicator status={mod.status} />
                  </td>
                  <td className="py-3 text-slate-300 space-y-0.5">
                    <p>{mod.summary}</p>
                    <p className="text-slate-500">{mod.requirements}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real System Logs & Error Console */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Registros y Errores del Sistema
              </h2>
              <p className="text-xs text-slate-400">
                Auditoría real de conexiones EMT Madrid, Sony Bravia, IA, temporizadores y estudio.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-sky-400/20 bg-slate-950/70 p-1 text-xs">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'error', label: 'Errores' },
                  { id: 'warn', label: 'Avisos' },
                  { id: 'info', label: 'Actividad' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer whitespace-nowrap ${
                    logFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadLogs(logFilter)}
              disabled={logsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/25 px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">
            No hay registros en este nivel de filtro.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-sky-400/15 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Hora</th>
                  <th className="py-2 pr-3 font-medium">Nivel</th>
                  <th className="py-2 pr-3 font-medium">Módulo</th>
                  <th className="py-2 pr-3 font-medium">Acción</th>
                  <th className="py-2 font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-400/10">
                {logs.map((entry) => (
                  <tr key={entry.id} className="align-top hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {entry.created_at.replace('T', ' ').slice(5, 19)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap font-mono">
                      <span
                        className={
                          entry.level === 'error'
                            ? 'text-rose-400 font-semibold'
                            : entry.level === 'warn'
                              ? 'text-amber-300'
                              : 'text-cyan-300'
                        }
                      >
                        {entry.level === 'error'
                          ? 'ERROR'
                          : entry.level === 'warn'
                            ? 'AVISO'
                            : 'INFO'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-200 whitespace-nowrap">
                      {entry.module}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-100">{entry.action}</td>
                    <td className="py-2.5 text-slate-400">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Cloud Architecture & Autonomous Android TV Guide */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
          <Laptop className="w-4 h-4 text-cyan-400" />
          <h2 className="font-display text-base font-semibold text-slate-100">
            Arquitectura Cloud Autónoma (TV Bravia independiente del MacBook)
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs text-slate-300">
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-cyan-200 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> 1. Núcleo Cloud + SQLite + WebSockets
            </h3>
            <p className="text-slate-400">
              La Sony Bravia KD-32W800 se conecta por defecto al backend cloud HTTPS y funciona 24/7 aunque el MacBook esté apagado. Este panel web sirve para administrar tareas, estudios, bus 174 y registros desde tu MacBook.
            </p>
            <pre className="rounded-lg bg-slate-950/90 border border-sky-400/15 p-3 font-mono text-[11px] text-cyan-200 overflow-x-auto">
{`# Claves IA gratuitas sin tarjeta (.env servidor)
GROQ_API_KEY=...
GEMINI_API_KEY=...
OPENROUTER_API_KEY=...
MISTRAL_API_KEY=...
# Transporte y TV Sony Bravia
EMT_CLIENT_ID=...
EMT_PASS_KEY=...
SONY_BRAVIA_IP=...
SONY_BRAVIA_PSK=...
SONY_BRAVIA_MAC=...`}
            </pre>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-cyan-200 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> 2. Compilación de APKs Android TV en GitHub Actions
            </h3>
            <p className="text-slate-400">
              Los workflows de CI en <code className="font-mono text-cyan-300">.github/workflows/</code> están limitados exclusivamente a las dos apps Android TV:
            </p>
            <ul className="space-y-1.5 text-slate-300 pt-1">
              <li>
                · <code className="font-mono text-cyan-300">build-android-kapah-tv.yml</code> — App principal KAPAH TV (<code className="font-mono text-slate-400">tv-display/android-tv/</code>)
              </li>
              <li>
                · <code className="font-mono text-cyan-300">build-android-info-crt.yml</code> — App independiente KAPAH INFO CRT (<code className="font-mono text-slate-400">kapah-info-crt/</code>)
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
