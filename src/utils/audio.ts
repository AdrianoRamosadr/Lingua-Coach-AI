import type { TargetLanguage, VoiceName } from '../types.ts';

export interface SpeechPlaybackHandle {
  onended: (() => void) | null;
  onerror: (() => void) | null;
  stop: () => void;
}

export interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: {
        transcript: string;
        confidence: number;
      };
    };
  };
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export function getSpeechRecognitionConstructor():
  | (new () => BrowserSpeechRecognition)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function stopAllSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function resolveBcp47Lang(language: 'pt' | 'en', variant?: TargetLanguage | string): string {
  if (variant === 'pt-PT' || variant === 'pt-BR' || variant === 'en-US' || variant === 'en-GB') {
    if (language === 'pt' && variant.startsWith('pt')) return variant;
    if (language === 'en' && variant.startsWith('en')) return variant;
  }
  return language === 'pt' ? 'pt-PT' : 'en-US';
}

function pickVoiceForLang(
  voices: SpeechSynthesisVoice[],
  bcp47: string,
  voiceProfile?: VoiceName | string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const exact = voices.filter((v) => v.lang.toLowerCase() === bcp47.toLowerCase());
  const prefix = bcp47.slice(0, 2).toLowerCase();
  const byPrefix = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  const pool = exact.length > 0 ? exact : byPrefix;
  if (pool.length === 0) return null;

  const indexOffset =
    voiceProfile === 'Kore'
      ? 1
      : voiceProfile === 'Puck'
        ? 2
        : voiceProfile === 'Charon'
          ? 3
          : voiceProfile === 'Fenrir'
            ? 4
            : 0;

  return pool[indexOffset % pool.length];
}

export async function playReferenceTts(params: {
  text: string;
  voiceName: string;
  language: 'pt' | 'en';
  variant?: string;
  slow?: boolean;
}): Promise<SpeechPlaybackHandle> {
  const handle: SpeechPlaybackHandle = {
    onended: null,
    onerror: null,
    stop: () => {
      stopAllSpeech();
    },
  };

  const cleanText = params.text.trim();
  if (!cleanText) {
    window.setTimeout(() => handle.onended?.(), 50);
    return handle;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    const timer = globalThis.setTimeout(() => handle.onended?.(), 500);
    handle.stop = () => globalThis.clearTimeout(timer);
    return handle;
  }

  const synth = window.speechSynthesis;
  try {
    synth.cancel();
  } catch {
    // ignore
  }

  const bcp47 = resolveBcp47Lang(params.language, params.variant);
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = bcp47;

  const baseRate = params.slow ? 0.68 : 0.98;
  const pitchByVoice: Record<string, number> = {
    Zephyr: 1.02,
    Kore: 1.08,
    Puck: 1.05,
    Charon: 0.92,
    Fenrir: 0.88,
  };
  utterance.rate = baseRate;
  utterance.pitch = pitchByVoice[params.voiceName] ?? 1.0;

  const voices = synth.getVoices();
  const matchedVoice = pickVoiceForLang(voices, bcp47, params.voiceName);
  if (matchedVoice) {
    utterance.voice = matchedVoice;
  }

  let settled = false;
  const safetyMs = Math.max(2500, Math.min(25000, cleanText.length * (params.slow ? 140 : 95)));
  const safetyTimer = window.setTimeout(() => {
    if (!settled) {
      settled = true;
      handle.onended?.();
    }
  }, safetyMs);

  utterance.onend = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(safetyTimer);
    handle.onended?.();
  };

  utterance.onerror = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(safetyTimer);
    handle.onended?.();
  };

  handle.stop = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(safetyTimer);
    stopAllSpeech();
    handle.onended?.();
  };

  try {
    synth.speak(utterance);
  } catch {
    window.clearTimeout(safetyTimer);
    window.setTimeout(() => handle.onended?.(), 300);
  }

  return handle;
}
