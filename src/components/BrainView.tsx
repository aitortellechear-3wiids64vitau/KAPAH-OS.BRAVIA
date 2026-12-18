import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  ImagePlus,
  Mic,
  MicOff,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { KapahSnapshot } from '../types/kapah';
import { KapahCoreOrb, type OrbState } from './KapahCoreOrb';
import { speakSpanishLocally } from '../utils/localSpeech';

interface BrainViewProps {
  snapshot: KapahSnapshot;
  onRefresh: () => Promise<void>;
}

export const BrainView: React.FC<BrainViewProps> = ({ snapshot, onRefresh }) => {
  const [input, setInput] = useState('');
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [sending, setSending] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(!snapshot.systemFlags.notificationsMuted);
  const [recording, setRecording] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failoverNote, setFailoverNote] = useState<string | null>(null);
  const [canContinue, setCanContinue] = useState(false);
  const [attachedImage, setAttachedImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  } | null>(null);
  const [newMemory, setNewMemory] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const pending = sessionStorage.getItem('kapah_pending_prompt');
    if (pending) {
      sessionStorage.removeItem('kapah_pending_prompt');
      setInput(pending);
    }
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [snapshot.chatMessages.length]);

  const playTts = async (text: string) => {
    if (!voiceEnabled || snapshot.systemFlags.notificationsMuted) return;
    await speakSpanishLocally(text, {
      onStart: () => setOrbState('speaking'),
      onEnd: () => setOrbState('idle'),
    });
  };

  const sendPromptText = async (message: string) => {
    const clean = message.trim();
    if (!clean || sending) return;

    setSending(true);
    setErrorMsg(null);
    setFailoverNote(null);
    setOrbState('thinking');

    try {
      const res = await fetch('/api/brain/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          imageBase64: attachedImage?.base64,
          imageMimeType: attachedImage?.mimeType,
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        error?: string;
        failoverNote?: string;
        canContinue?: boolean;
      };
      if (!res.ok) {
        throw new Error(data.error || `Error HTTP ${res.status}`);
      }
      setInput('');
      setAttachedImage(null);
      setFailoverNote(data.failoverNote ?? null);
      setCanContinue(Boolean(data.canContinue));
      await onRefresh();
      if (data.reply && voiceEnabled && !snapshot.systemFlags.notificationsMuted) {
        void playTts(data.reply);
      } else {
        setOrbState('idle');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al consultar KAPAH Brain');
      setOrbState('idle');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await sendPromptText(input);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setAttachedImage({
        base64,
        mimeType: file.type || 'image/png',
        previewUrl: result,
      });
    };
    reader.readAsDataURL(file);
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      setErrorMsg(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const base64 = String(reader.result || '').split(',')[1] || '';
          setOrbState('thinking');
          try {
            const res = await fetch('/api/brain/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType: blob.type || 'audio/webm' }),
            });
            const data = (await res.json()) as { transcript?: string; error?: string };
            if (!res.ok) throw new Error(data.error || 'Error al transcribir');
            if (data.transcript) {
              setInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript!));
            }
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Error en transcripción de voz');
          } finally {
            setOrbState('idle');
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setOrbState('listening');
    } catch {
      setErrorMsg('Permiso de micrófono denegado o no disponible.');
      setOrbState('idle');
    }
  };

  const addAuthorizedMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemory.trim()) return;
    await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: newMemory.trim(), category: 'Autorizado' }),
    });
    setNewMemory('');
    await onRefresh();
  };

  const deleteMemory = async (id: number) => {
    await fetch(`/api/memories/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const clearHistory = async () => {
    await fetch('/api/brain/history', { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Main Conversational Console */}
      <section className="lg:col-span-8 hud-panel rounded-2xl flex flex-col min-h-[600px] max-h-[78vh]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 px-5 py-4">
          <div className="flex items-center gap-3">
            <Brain className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                KAPAH Brain · Asistente Multimodal
              </h2>
              <p className="text-xs text-slate-400">
                Proveedor: {snapshot.systemFlags.aiProvider.toUpperCase()} · {snapshot.systemFlags.aiModel} · Nivel gratuito (0 €) · Voz local sin consumo de tokens
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/50 cursor-pointer"
            >
              {voiceEnabled && !snapshot.systemFlags.notificationsMuted ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> Voz activa
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" /> Voz silenciada
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void clearHistory()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/20 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Limpiar
            </button>
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {snapshot.chatMessages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-4">
              <KapahCoreOrb state={orbState} size="md" label="KAPAH Brain listo" />
              <div className="max-w-md space-y-2">
                <p className="text-sm text-slate-200">
                  Puedes pedirme consultar tus tareas, proponer un plan de organización, analizar una imagen o activar rutinas como Modo Descanso.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  {[
                    '¿Qué tareas tengo pendientes hoy?',
                    'Propón mejoras para organizar mi semana',
                    'Activa la rutina Modo Descanso',
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setInput(suggestion)}
                      className="rounded-lg border border-sky-400/20 bg-slate-900/60 px-3 py-1.5 text-xs text-cyan-200 hover:border-cyan-400/50 cursor-pointer"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            snapshot.chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-blue-600/85 text-white'
                      : 'border border-sky-400/20 bg-slate-900/85 text-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-1 text-[11px] opacity-75">
                    <span>{msg.role === 'user' ? snapshot.systemFlags.operatorName : 'KAPAH Brain'}</span>
                    <span className="font-mono">{msg.created_at.slice(11, 16)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                  {msg.has_image === 1 && (
                    <p className="mt-1.5 text-[11px] text-cyan-200">
                      Imagen adjunta procesada en memoria (no almacenada)
                    </p>
                  )}
                  {msg.tools_used && (
                    <p className="mt-1.5 text-[11px] font-mono text-cyan-300">
                      Acciones ejecutadas: {JSON.parse(msg.tools_used).join(', ')}
                    </p>
                  )}
                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => void playTts(msg.content)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" /> Escuchar
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {failoverNote && (
          <div className="mx-5 mb-2 rounded-lg border border-amber-400/35 bg-amber-950/35 px-3.5 py-2 text-xs text-amber-200">
            {failoverNote}
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 mb-2 rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {canContinue && !sending && (
          <div className="mx-5 mb-2 flex items-center justify-end">
            <button
              type="button"
              onClick={() => void sendPromptText('Continúa la explicación anterior desde donde la dejaste.')}
              className="rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 cursor-pointer whitespace-nowrap"
            >
              Continuar respuesta
            </button>
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSend} className="border-t border-sky-400/15 p-4 space-y-3">
          {attachedImage && (
            <div className="flex items-center gap-3 rounded-lg border border-sky-400/25 bg-slate-950/70 p-2">
              <img
                src={attachedImage.previewUrl}
                alt="Vista previa adjunta"
                className="h-12 w-12 rounded object-cover"
              />
              <span className="text-xs text-slate-300 flex-1">
                Imagen lista para análisis multimodal (se procesa sin guardarse en disco)
              </span>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-1.5 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-2.5 rounded-lg border border-sky-400/25 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300 cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
              title="Adjuntar imagen o captura"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleRecording()}
              className={`p-2.5 rounded-lg border transition-colors cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center ${
                recording
                  ? 'border-rose-400 bg-rose-500/20 text-rose-300'
                  : 'border-sky-400/25 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-300'
              }`}
              title={recording ? 'Detener dictado' : 'Hablar por micrófono'}
            >
              {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe o dicta a KAPAH Brain..."
              className="flex-1 rounded-lg border border-sky-400/25 bg-slate-950/75 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none min-h-[44px]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-45 transition-colors cursor-pointer min-h-[44px] whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">{sending ? 'Procesando' : 'Enviar'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Right Rail: Visual Core + Authorized Memories */}
      <aside className="lg:col-span-4 space-y-6">
        <section className="hud-panel rounded-2xl p-5 flex flex-col items-center text-center">
          <KapahCoreOrb state={orbState} size="lg" />
          <p className="mt-3 text-xs text-slate-400 max-w-xs leading-relaxed">
            KAPAH Brain nunca inventa información cuando no existen datos reales en SQLite o en una captura autorizada.
          </p>
        </section>

        <section className="hud-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-sky-400/15 pb-3">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Memoria Autorizada
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            Solo se conserva la información que autorices expresamente. Puedes revocar cualquier registro en un clic.
          </p>

          <form onSubmit={addAuthorizedMemory} className="flex gap-2">
            <input
              type="text"
              value={newMemory}
              onChange={(e) => setNewMemory(e.target.value)}
              placeholder="Ej: Mi hora habitual de descanso es 23:30"
              className="flex-1 rounded-lg border border-sky-400/20 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-cyan-500/20 border border-cyan-400/40 p-2 text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
              aria-label="Guardar memoria autorizada"
            >
              <Plus className="w-4 h-4" />
            </button>
          </form>

          {snapshot.memories.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">No hay memorias guardadas todavía.</p>
          ) : (
            <ul className="divide-y divide-sky-400/10 max-h-64 overflow-y-auto">
              {snapshot.memories.map((mem) => (
                <li key={mem.id} className="py-2.5 flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-200">{mem.content}</p>
                    <p className="text-[11px] text-slate-500">{mem.category}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteMemory(mem.id)}
                    className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    aria-label="Revocar memoria"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
};
