import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  return (
    <>
      {isInstallable ? (
        <button
          onClick={install}
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-500/15 border border-cyan-400/40 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Instalar App
        </button>
      ) : (
        <button
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-sky-400/25 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Instalar KAPAH Mobile en iPhone 16 Plus"
        >
          <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">{isIOS ? 'Instalar en iOS' : 'PWA Móvil'}</span>
        </button>
      )}

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl hud-panel p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-sky-400/15 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-100">
                Instalar KAPAH Mobile en iPhone
              </h3>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="p-2 text-slate-400 hover:text-slate-100 cursor-pointer"
                aria-label="Cerrar guía de instalación"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
              <p>
                KAPAH OS incluye soporte nativo PWA para tu iPhone 16 Plus con sincronización en tiempo real mediante WebSockets:
              </p>
              <ol className="list-decimal list-inside space-y-2 text-slate-200">
                <li>
                  Abre esta dirección en <strong>Safari</strong> desde tu iPhone.
                </li>
                <li className="flex items-start gap-2">
                  <span>Pulsa el botón</span>
                  <span className="inline-flex items-center gap-1 text-cyan-300 font-medium">
                    <Share className="w-3.5 h-3.5" /> Compartir
                  </span>
                  <span>en la barra inferior.</span>
                </li>
                <li>
                  Desliza y selecciona <strong>Añadir a pantalla de inicio</strong>.
                </li>
              </ol>
            </div>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="mt-6 w-full rounded-lg bg-blue-600 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/90 px-3 py-2 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      Sin conexión — Mostrando datos en caché local
    </div>
  );
};
