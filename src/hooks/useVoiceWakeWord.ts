import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrbState } from '../components/KapahCoreOrb';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface UseVoiceWakeWordOptions {
  wakeWord: string;
  enabled: boolean;
  privacyPaused: boolean;
  notificationsMuted: boolean;
  onCommandCompleted?: () => Promise<void>;
}

export function useVoiceWakeWord({
  wakeWord,
  enabled,
  privacyPaused,
  notificationsMuted,
  onCommandCompleted,
}: UseVoiceWakeWordOptions) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [lastHeard, setLastHeard] = useState<string>('');
  const [lastReply, setLastReply] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const busyRef = useRef(false);
  const shouldKeepListeningRef = useRef(false);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    setSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  const speakSpanish = useCallback(
    async (text: string) => {
      if (notificationsMuted || !text.trim()) return;
      try {
        setOrbState('speaking');
        const res = await fetch('/api/brain/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
        if (!res.ok) {
          setOrbState('idle');
          return;
        }
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (!data.audioBase64) {
          setOrbState('idle');
          return;
        }
        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        audio.onended = () => setOrbState('idle');
        audio.onerror = () => setOrbState('idle');
        await audio.play();
      } catch {
        setOrbState('idle');
      }
    },
    [notificationsMuted]
  );

  const executeVoiceCommand = useCallback(
    async (
      commandText: string,
      options?: { briefMode?: boolean; platform?: 'tv' | 'web' | 'macos' | 'ios' }
    ) => {
      const clean = commandText.trim();
      if (!clean || busyRef.current) return;
      busyRef.current = true;
      setVoiceError(null);
      setOrbState('thinking');
      setLastHeard(clean);

      try {
        const res = await fetch('/api/brain/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: clean,
            briefMode: options?.briefMode,
            platform: options?.platform,
          }),
        });
        const data = (await res.json()) as { reply?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Error HTTP ${res.status}`);
        }
        const reply = data.reply || 'Orden ejecutada.';
        setLastReply(reply);
        if (onCommandCompleted) {
          await onCommandCompleted();
        }
        await speakSpanish(reply);
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Error procesando orden de voz.');
        setOrbState('idle');
      } finally {
        busyRef.current = false;
      }
    },
    [onCommandCompleted, speakSpanish]
  );

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    shouldKeepListeningRef.current = Boolean(RecCtor && enabled && !privacyPaused);

    if (!RecCtor || !enabled || privacyPaused) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }

    const rec = new RecCtor();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = false;

    const cleanWake = (wakeWord || 'kapah').trim().toLowerCase();

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res.isFinal) continue;
        const transcript = (res[0]?.transcript || '').trim();
        if (!transcript) continue;

        const lower = transcript.toLowerCase();
        const wakeIdx = lower.indexOf(cleanWake);
        if (wakeIdx !== -1) {
          const afterWake = transcript
            .slice(wakeIdx + cleanWake.length)
            .replace(/^[,:.\s]+/, '')
            .trim();
          if (afterWake.length >= 2) {
            void executeVoiceCommand(afterWake);
          } else {
            setLastHeard(`${wakeWord} (esperando orden...)`);
            void speakSpanish('Te escucho.');
          }
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setVoiceError('Permiso de micrófono denegado para activación por voz.');
        shouldKeepListeningRef.current = false;
        setListening(false);
      }
    };

    rec.onend = () => {
      if (shouldKeepListeningRef.current) {
        window.setTimeout(() => {
          if (shouldKeepListeningRef.current) {
            try {
              rec.start();
            } catch {
              // Ignore start race
            }
          }
        }, 450);
      } else {
        setListening(false);
      }
    };

    try {
      rec.start();
      recognitionRef.current = rec;
      setListening(true);
      setVoiceError(null);
    } catch {
      setListening(false);
    }

    return () => {
      shouldKeepListeningRef.current = false;
      rec.onend = null;
      rec.stop();
    };
  }, [enabled, privacyPaused, wakeWord, executeVoiceCommand, speakSpanish]);

  return {
    supported,
    listening,
    orbState,
    lastHeard,
    lastReply,
    voiceError,
    executeVoiceCommand,
    speakSpanish,
  };
}
