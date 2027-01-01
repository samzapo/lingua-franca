import { Capacitor } from '@capacitor/core';

export function isNativePlatform(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function canSpeak(): boolean {
  if (isNativePlatform()) {
    return true;
  }
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function canSpeakRussian(): boolean {
  return canSpeak();
}

export function speakText(word: string, lang = 'ru-RU'): boolean {
  const clean = word.replace(/\u0301/g, '').trim();
  if (!clean) return false;

  if (isNativePlatform()) {
    void (async () => {
      try {
        const { TextToSpeech, QueueStrategy } = await import('@capacitor-community/text-to-speech');
        await TextToSpeech.stop().catch(() => undefined);
        await TextToSpeech.speak({
          text: clean,
          lang,
          rate: 0.88,
          queueStrategy: QueueStrategy.Flush,
        });
      } catch {
        // Ignore TTS failures if the device lacks a matching voice or TTS engine.
      }
    })();
    return true;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = lang;
    utter.rate = 0.88;
    const prefix = lang.split('-')[0].toLowerCase();
    const voices = synth.getVoices();
    const match =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
    if (match) {
      utter.voice = match;
    }
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function speakRussian(word: string): boolean {
  return speakText(word, 'ru-RU');
}
