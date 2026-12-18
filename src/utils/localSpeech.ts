/**
 * Free, zero-quota browser Text-to-Speech using the OS/browser Web Speech API (es-ES).
 * Decouples voice synthesis completely from conversational LLM token limits.
 */
export function speakSpanishLocally(
  text: string,
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
  }
): Promise<void> {
  return new Promise((resolve) => {
    const clean = text.trim();
    if (
      !clean ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      callbacks?.onEnd?.();
      resolve();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean.slice(0, 750));
      utterance.lang = 'es-ES';
      utterance.rate = 1.02;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const spanishVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('es-es')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('es'));
      if (spanishVoice) {
        utterance.voice = spanishVoice;
      }

      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        callbacks?.onEnd?.();
        resolve();
      };

      utterance.onstart = () => {
        callbacks?.onStart?.();
      };
      utterance.onend = done;
      utterance.onerror = done;

      callbacks?.onStart?.();
      window.speechSynthesis.speak(utterance);

      // Safety timeout in case a headless/embedded browser never fires onend
      window.setTimeout(done, Math.min(18_000, Math.max(4_000, clean.length * 75)));
    } catch {
      callbacks?.onEnd?.();
      resolve();
    }
  });
}

export function stopSpanishSpeechLocally(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}
