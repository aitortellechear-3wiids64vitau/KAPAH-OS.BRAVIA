import React from 'react';
import { Laptop, Layers, Terminal } from 'lucide-react';
import type { KapahSnapshot } from '../types/kapah';
import { StatusIndicator } from './StatusIndicator';

interface SystemStatusViewProps {
  snapshot: KapahSnapshot;
}

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({ snapshot }) => {
  return (
    <div className="space-y-6">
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
              3. Sony Bravia KD-32W800 APK + RMF-TX520E
            </h3>
            <p className="text-slate-400">
              El proyecto Android TV nativo en <code className="font-mono text-cyan-300">tv-display/android-tv/</code> compila el APK para pantalla 1366×768 e incluye diagnóstico de teclas del mando RMF-TX520E (<code className="font-mono text-cyan-300">adb logcat -s KAPAH_RMF</code>).
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-cyan-200">
              4. Repositorio Privado GitHub (KAPAH-OS)
            </h3>
            <p className="text-slate-400">
              Las reglas de <code className="font-mono text-cyan-300">.gitignore</code> protegen <code className="font-mono text-cyan-300">.env</code> y <code className="font-mono text-cyan-300">kapah.db*</code>. Sigue <code className="font-mono text-cyan-300">docs/GITHUB_SETUP.md</code> o usa el botón de GitHub en AI Studio para crear tu repositorio privado.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
