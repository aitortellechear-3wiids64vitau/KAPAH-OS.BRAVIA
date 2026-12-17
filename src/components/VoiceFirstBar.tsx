import React, { useState } from 'react';
import { Mic, MicOff, Shield, Volume2 } from 'lucide-react';
import type { SystemStateFlags } from '../types/kapah';
import type { OrbState } from './KapahCoreOrb';

interface VoiceFirstBarProps {
  flags: SystemStateFlags;
  supported: boolean;
  listening: boolean;
  orbState: OrbState;
  lastHeard: string;
  lastReply: string;
  voiceError: string | null;
  onRefresh: () => Promise<void>;
  onManualCommand: (cmd: string) => Promise<void>;
}

export const VoiceFirstBar: React.FC<VoiceFirstBarProps> = ({
  flags,
  supported,
  listening,
  orbState,
  lastHeard,
  lastReply,
  voiceError,
  onRefresh,
  onManualCommand,
}) => {
  const [wakeInput, setWakeInput] = useState(flags.wakeWord || 'Kapah');
  const [editingWake, setEditingWake] = useState(false);
  const [quickVoiceText, setQuickVoiceText] = useState('');

  const togglePrivacyPause = async () => {
    await fetch('/api/system/flags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voicePrivacyPaused: !flags.voicePrivacyPaused }),
    });
    await onRefresh();
  };

  const saveWakeWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wakeInput.trim()) return;
    await fetch('/api/system/flags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wakeWord: wakeInput.trim() }),
    });
    setEditingWake(false);
    await onRefresh();
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickVoiceText.trim()) return;
    const cmd = quickVoiceText.trim();
    setQuickVoiceText('');
    await onManualCommand(cmd);
  };

  return (
    <section className="hud-panel rounded-2xl px-4 py-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => void togglePrivacyPause()}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              flags.voicePrivacyPaused || !supported
                ? 'border border-slate-700 bg-slate-900 text-slate-300'
                : listening
                  ? 'border border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                  : 'border border-amber-400/40 bg-amber-950/40 text-amber-200'
            }`}
          >
            {flags.voicePrivacyPaused || !listening ? (
              <>
                <MicOff className="w-3.5 h-3.5 text-slate-400" />
                {supported ? 'Escucha pausada (Privacidad)' : 'Wake Word no compatible aquí'}
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-cyan-300" />
                Escuchando «{flags.wakeWord}» · {orbState}
              </>
            )}
          </button>

          {!editingWake ? (
            <button
              type="button"
              onClick={() => {
                setWakeInput(flags.wakeWord);
                setEditingWake(true);
              }}
              className="text-xs text-slate-400 hover:text-cyan-300 cursor-pointer whitespace-nowrap"
            >
              Cambiar palabra clave ({flags.wakeWord})
            </button>
          ) : (
            <form onSubmit={saveWakeWord} className="flex items-center gap-1.5">
              <input
                type="text"
                value={wakeInput}
                onChange={(e) => setWakeInput(e.target.value)}
                className="w-28 rounded border border-cyan-400/40 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="rounded bg-blue-600 px-2.5 py-1 text-xs text-white cursor-pointer"
              >
                Guardar
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Shield className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>Procesamiento local de palabra clave · Sin grabaciones</span>
        </div>
      </div>

      {/* Quick Voice Command Bar (works even when mic is muted for testing or silent use) */}
      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={quickVoiceText}
          onChange={(e) => setQuickVoiceText(e.target.value)}
          placeholder={`Di «${flags.wakeWord}, ¿qué tengo hoy?» o prueba una orden por escrito...`}
          className="flex-1 rounded-lg border border-sky-400/20 bg-slate-950/65 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600/90 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer whitespace-nowrap"
        >
          <Volume2 className="w-3.5 h-3.5" /> Ejecutar por voz
        </button>
      </form>

      {(lastHeard || lastReply || voiceError) && (
        <div className="border-t border-sky-400/15 pt-2 text-xs space-y-1">
          {voiceError && <p className="text-rose-300">{voiceError}</p>}
          {lastHeard && (
            <p className="text-slate-400">
              Orden detectada: <span className="text-cyan-200">«{lastHeard}»</span>
            </p>
          )}
          {lastReply && <p className="text-slate-200">{lastReply}</p>}
        </div>
      )}
    </section>
  );
};
