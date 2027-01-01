import { Capacitor } from '@capacitor/core';

export function isNativePlatform(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function canSpeakRussian(): boolean {
  if (isNativePlatform()) {
    return true;
  }
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakRussian(word: string): boolean {
  const clean = word.replace(/\u0301/g, '').trim();
  if (!clean) return false;

  if (isNativePlatform()) {
    void (async () => {
      try {
        const { TextToSpeech, QueueStrategy } = await import('@capacitor-community/text-to-speech');
        await TextToSpeech.stop().catch(() => undefined);
        await TextToSpeech.speak({
          text: clean,
          lang: 'ru-RU',
          rate: 0.88,
          queueStrategy: QueueStrategy.Flush,
        });
      } catch {
        // Ignore TTS failures if the device lacks a Russian voice or TTS engine.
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
    utter.lang = 'ru-RU';
    utter.rate = 0.88;
    const voices = synth.getVoices();
    const ruVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ru'));
    if (ruVoice) {
      utter.voice = ruVoice;
    }
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}
