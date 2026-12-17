import React, { useEffect, useState } from 'react';
import { Check, Laptop, Layers, Sparkles, Terminal } from 'lucide-react';
import type { AiCapabilitiesStatus, KapahSnapshot } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface SystemStatusViewProps {
  snapshot: KapahSnapshot;
  onRefresh?: () => Promise<void>;
}

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({ snapshot, onRefresh }) => {
  const [aiStatus, setAiStatus] = useState<AiCapabilitiesStatus | null>(null);
  const [aiProvider, setAiProvider] = useState<'gemini' | 'groq' | 'openrouter'>(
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

  useEffect(() => {
    const loadAiStatus = async () => {
      try {
        const res = await fetch('/api/ai/status');
        if (res.ok) {
          const data = (await res.json()) as AiCapabilitiesStatus;
          setAiStatus(data);
        }
      } catch {
        // Handled cleanly
      }
    };
    void loadAiStatus();
  }, [snapshot.systemFlags.aiProvider, snapshot.systemFlags.aiModel]);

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
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (onRefresh) await onRefresh();
      setSaveMessage('Preferencias de IA y clima guardadas en SQLite.');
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
      {/* Multi-Provider Free Tier AI & Weather Configuration (NO API KEY INPUTS IN UI) */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Configuración de IA Multiproveedor y Clima
              </h2>
              <p className="text-xs text-slate-400">
                Las claves API permanecen exclusivamente en las variables de entorno del servidor (.env) y nunca en las apps cliente.
              </p>
            </div>
          </div>
          {activeProviderMeta && (
            <span
              className={`text-xs font-mono ${
                activeProviderMeta.configured ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {activeProviderMeta.configured
                ? `${activeProviderMeta.name}: clave configurada en servidor`
                : `${activeProviderMeta.name}: falta variable en .env`}
            </span>
          )}
        </div>

        <form onSubmit={handleSavePreferences} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium" htmlFor="kapah-ai-provider">
              Proveedor de IA gratuito / compatible
            </label>
            <select
              id="kapah-ai-provider"
              value={aiProvider}
              onChange={(e) => {
                const next = e.target.value as 'gemini' | 'groq' | 'openrouter';
                setAiProvider(next);
                const firstModel = aiStatus?.providers.find((p) => p.id === next)?.models[0];
                if (firstModel) setAiModel(firstModel);
              }}
              className="w-full rounded-lg border border-sky-400/25 bg-slate-950/80 px-3 py-2 text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              <option value="gemini">Google Gemini (Recomendado · GEMINI_API_KEY)</option>
              <option value="groq">Groq Free Tier (Llama 3.3 · GROQ_API_KEY)</option>
              <option value="openrouter">OpenRouter Free (OPENROUTER_API_KEY)</option>
            </select>
            {activeProviderMeta && (
              <p className="text-[11px] text-slate-400">{activeProviderMeta.freeTierInfo}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-slate-300 font-medium" htmlFor="kapah-ai-model">
              Modelo activo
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
              className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Guardar preferencias'}
            </button>
          </div>
        </form>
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

      {/* MacBook Pro M1 Pro Local Installation Guide */}
      <section className="hud-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
          <Laptop className="w-4 h-4 text-cyan-400" />
          <h2 className="font-display text-base font-semibold text-slate-100">
            Instalación Local en MacBook Pro M1 Pro (macOS + FastAPI + Stockfish)
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs text-slate-300">
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-cyan-200 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> 1. Servidor Web + SQLite + WebSockets
            </h3>
            <p className="text-slate-400">
              Ejecuta el núcleo completo con base de datos SQLite y sincronización en red local para tu Mac, Sony Bravia e iPhone 16 Plus:
            </p>
            <pre className="rounded-lg bg-slate-950/90 border border-sky-400/15 p-3 font-mono text-[11px] text-cyan-200 overflow-x-auto">
{`brew install node python@3.12 stockfish
cp .env.example .env
npm install
npm run dev`}
            </pre>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-cyan-200 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" /> 2. Backend Companion Python FastAPI (python-backend/)
            </h3>
            <p className="text-slate-400">
              El proyecto incluye un backend real en <code className="font-mono text-cyan-300">python-backend/main.py</code> preparado para Stockfish nativo Apple Silicon, Home Assistant y Sony Bravia:
            </p>
            <pre className="rounded-lg bg-slate-950/90 border border-sky-400/15 p-3 font-mono text-[11px] text-cyan-200 overflow-x-auto">
{`cd python-backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000`}
            </pre>
          </div>
        </div>

        <div className="border-t border-sky-400/15 pt-4 grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs text-slate-300">
          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-cyan-200">
              3. Sony Bravia KD-32W800 (KAPAH TV + KAPAH INFO CRT)
            </h3>
            <p className="text-slate-400">
              Los proyectos Android TV nativos en <code className="font-mono text-cyan-300">tv-display/android-tv/</code> y <code className="font-mono text-cyan-300">kapah-info-crt/</code> compilan dos APK independientes mediante GitHub Actions.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-cyan-200">
              4. Apps nativas macOS (ARM64) e iOS (iPhone 16 Plus)
            </h3>
            <p className="text-slate-400">
              Compilables desde <code className="font-mono text-cyan-300">macos-app/</code> e <code className="font-mono text-cyan-300">ios-app/</code> usando los workflows separados en <code className="font-mono text-cyan-300">.github/workflows/</code>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
