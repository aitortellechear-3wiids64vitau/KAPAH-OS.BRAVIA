import React, { useEffect, useState } from 'react';
import {
  Brain,
  Bus,
  Calendar,
  Cpu,
  Eye,
  GraduationCap,
  Home,
  LayoutDashboard,
  Monitor,
  Smartphone,
  Tv,
  X,
} from 'lucide-react';
import { BrainView } from './components/BrainView';
import { DashboardView } from './components/DashboardView';
import { HomeRoutinesView } from './components/HomeRoutinesView';
import { LifeView } from './components/LifeView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { StudyPlannerView } from './components/StudyPlannerView';
import { SystemStatusView } from './components/SystemStatusView';
import { TransitView } from './components/TransitView';
import { TvDisplayView } from './components/TvDisplayView';
import { VisionScreenView } from './components/VisionScreenView';
import { VoiceFirstBar } from './components/VoiceFirstBar';
import { useKapahStore } from './hooks/useKapahStore';
import { useVoiceWakeWord } from './hooks/useVoiceWakeWord';
import type { ViewportMode } from './types/kapah';

type TabId = 'dashboard' | 'brain' | 'transit' | 'study' | 'life' | 'vision' | 'home' | 'system';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Panel Central', mobileLabel: 'Panel', icon: LayoutDashboard },
  { id: 'brain', label: 'KAPAH Brain', mobileLabel: 'Brain', icon: Brain },
  { id: 'transit', label: 'Bus 174 · 5255', mobileLabel: 'Bus 174', icon: Bus },
  { id: 'study', label: 'Plan Estudio', mobileLabel: 'Estudio', icon: GraduationCap },
  { id: 'life', label: 'Agenda y Timers', mobileLabel: 'Agenda', icon: Calendar },
  { id: 'vision', label: 'Vision y Screen', mobileLabel: 'Visión', icon: Eye },
  { id: 'home', label: 'Bravia y Casa', mobileLabel: 'Casa', icon: Home },
  { id: 'system', label: 'Admin y Registros', mobileLabel: 'Admin', icon: Cpu },
];

const MOBILE_TABS: TabId[] = ['dashboard', 'brain', 'transit', 'study', 'home'];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [viewportMode, setViewportMode] = useState<ViewportMode>(() =>
    typeof window !== 'undefined' && window.location.search.includes('mode=tv') ? 'tv' : 'auto'
  );
  const { snapshot, loading, error, wsStatus, lastRoutineAlert, clearRoutineAlert, refresh } =
    useKapahStore();

  const voice = useVoiceWakeWord({
    wakeWord: snapshot?.systemFlags.wakeWord || 'Kapah',
    enabled: snapshot?.systemFlags.voiceFirstEnabled ?? false,
    privacyPaused: snapshot?.systemFlags.voicePrivacyPaused ?? true,
    notificationsMuted: snapshot?.systemFlags.notificationsMuted ?? false,
    onCommandCompleted: refresh,
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('mode=tv')) {
      setViewportMode('tv');
    }
  }, []);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const handleNavigate = (tab: string) => {
    if (NAV_ITEMS.some((n) => n.id === tab)) {
      setActiveTab(tab as TabId);
    }
  };

  if (viewportMode === 'tv' && snapshot) {
    return (
      <TvDisplayView
        snapshot={snapshot}
        orbState={voice.orbState}
        voiceSupported={voice.supported}
        voiceListening={voice.listening}
        voiceError={voice.voiceError}
        lastHeard={voice.lastHeard}
        lastReply={voice.lastReply}
        onExitTvMode={() => setViewportMode('auto')}
        onVoiceCommand={(cmd) =>
          voice.executeVoiceCommand(cmd, {
            briefMode: snapshot.systemFlags.briefTvReplies,
            platform: 'tv',
          })
        }
      />
    );
  }

  return (
    <div className="min-h-screen hud-grid-bg text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-sky-400/15 bg-[#060B16]/90 backdrop-blur-xl z-30">
        <div className="px-6 py-5 border-b border-sky-400/15">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="font-display text-xl font-bold tracking-tight text-slate-50 whitespace-nowrap cursor-pointer"
          >
            KAPAH <span className="text-cyan-400">OS</span>
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600/20 text-cyan-200 border border-cyan-400/35'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/60 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : ''}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Live WebSocket Sync Telemetry (Real Connection State Only) */}
        <div className="px-5 py-4 border-t border-sky-400/15 text-xs space-y-1.5">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatus === 'connected'
                  ? 'bg-emerald-400'
                  : wsStatus === 'reconnecting'
                    ? 'bg-amber-400'
                    : 'bg-rose-500'
              }`}
            />
            <span className="text-slate-300">
              {wsStatus === 'connected'
                ? 'Sincronización WebSocket activa'
                : wsStatus === 'reconnecting'
                  ? 'Reconectando WebSocket...'
                  : 'WebSocket desconectado'}
            </span>
          </div>
          {snapshot && (
            <p className="text-slate-500 font-mono">
              Clientes activos: {snapshot.stats.connectedClients}
            </p>
          )}
          <p className="text-[11px] text-slate-400 pt-1">
            Centro Admin Web · TV Bravia autónoma 24/7
          </p>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-8">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 px-4 sm:px-6 h-14 border-b border-sky-400/15 bg-[#050912]/85 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-base font-bold text-slate-50 whitespace-nowrap shrink-0">
              KAPAH <span className="text-cyan-400">OS</span>
            </span>
            <span className="hidden lg:inline text-sm font-medium text-slate-300 truncate">
              KAPAH OS / {currentNav.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('vision')}
              className="lg:hidden inline-flex items-center gap-1 rounded-lg border border-sky-400/20 px-2.5 py-1.5 text-xs text-slate-300 cursor-pointer"
              aria-label="Visión y Pantalla"
            >
              <Eye className="w-3.5 h-3.5 text-cyan-400" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('system')}
              className="lg:hidden inline-flex items-center gap-1 rounded-lg border border-sky-400/20 px-2.5 py-1.5 text-xs text-slate-300 cursor-pointer"
              aria-label="Integraciones y sistema"
            >
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            </button>

            <div className="hidden sm:flex items-center gap-1 rounded-lg border border-sky-400/20 bg-slate-950/70 p-0.5">
              <button
                type="button"
                onClick={() => setViewportMode('auto')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewportMode === 'auto'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> Escritorio
              </button>
              <button
                type="button"
                onClick={() => setViewportMode('tv')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewportMode === 'tv'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Tv className="w-3.5 h-3.5" /> TV Display
              </button>
              <button
                type="button"
                onClick={() => setViewportMode('mobile')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  viewportMode === 'mobile'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Vista Móvil
              </button>
            </div>

            <PWAInstallButton />
          </div>
        </header>

        {/* Routine Executed Banner */}
        {lastRoutineAlert && (
          <div className="mx-4 sm:mx-6 mt-4 flex items-center justify-between gap-3 rounded-xl border border-cyan-400/40 bg-cyan-950/60 px-4 py-2.5 text-xs text-cyan-100">
            <span>{lastRoutineAlert}</span>
            <button
              type="button"
              onClick={clearRoutineAlert}
              className="p-1 text-cyan-300 hover:text-white cursor-pointer"
              aria-label="Cerrar aviso de rutina"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Viewport Container */}
        <main
          className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 space-y-5 transition-all ${
            viewportMode === 'mobile' ? 'max-w-[430px]' : 'max-w-7xl'
          }`}
        >
          {snapshot && (
            <VoiceFirstBar
              flags={snapshot.systemFlags}
              supported={voice.supported}
              listening={voice.listening}
              orbState={voice.orbState}
              lastHeard={voice.lastHeard}
              lastReply={voice.lastReply}
              voiceError={voice.voiceError}
              onRefresh={refresh}
              onManualCommand={voice.executeVoiceCommand}
            />
          )}

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="h-56 rounded-2xl hud-panel animate-pulse" />
              <div className="h-56 rounded-2xl hud-panel animate-pulse" />
            </div>
          ) : error || !snapshot ? (
            <div className="hud-panel rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-rose-300">
                {error || 'No se pudo conectar con KAPAH Core.'}
              </p>
              <button
                type="button"
                onClick={() => void refresh()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
              >
                Reintentar conexión
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  snapshot={snapshot}
                  viewportMode={viewportMode}
                  onNavigate={handleNavigate}
                  onRefresh={refresh}
                />
              )}
              {activeTab === 'brain' && (
                <BrainView snapshot={snapshot} onRefresh={refresh} />
              )}
              {activeTab === 'transit' && (
                <TransitView
                  snapshot={snapshot}
                  onRefresh={refresh}
                  onSpeakText={voice.speakSpanish}
                />
              )}
              {activeTab === 'study' && (
                <StudyPlannerView snapshot={snapshot} onRefresh={refresh} />
              )}
              {activeTab === 'life' && (
                <LifeView snapshot={snapshot} onRefresh={refresh} />
              )}
              {activeTab === 'vision' && (
                <VisionScreenView snapshot={snapshot} onRefresh={refresh} />
              )}
              {activeTab === 'home' && (
                <HomeRoutinesView snapshot={snapshot} onRefresh={refresh} />
              )}
              {activeTab === 'system' && (
                <SystemStatusView snapshot={snapshot} onRefresh={refresh} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile PWA Bottom Thumb-Zone Navigation (5 primary destinations, >= 44px touch targets) */}
      <nav
        aria-label="Navegación móvil KAPAH"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-sky-400/20 bg-[#050912]/92 backdrop-blur-lg pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {MOBILE_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer ${
                  active ? 'text-cyan-300' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-medium tracking-tight">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
