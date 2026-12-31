export function canSpeakRussian(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakRussian(word: string): boolean {
  if (!canSpeakRussian()) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const clean = word.replace(/\u0301/g, '');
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
