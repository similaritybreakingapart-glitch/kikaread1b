import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Capacitor } from '@capacitor/core';

const LANG = 'de-DE';
let currentRate = parseFloat(localStorage.getItem('kika_tts_rate')) || 0.95;

export function getSpeechRate() {
  return currentRate;
}

export function setSpeechRate(rate) {
  const parsed = parseFloat(rate);
  if (!Number.isFinite(parsed)) return;
  currentRate = Math.max(0.5, Math.min(2.0, parsed));
  localStorage.setItem('kika_tts_rate', String(currentRate));
}

/**
 * Speak German text and resolve when finished.
 * Uses native Android TextToSpeech engine on mobile (Capacitor),
 * and standard Web Speech API as fallback in regular browsers.
 */
export async function speakGerman(text) {
  if (!text) return;
  const clean = text.trim();
  if (!clean) return;

  try {
    if (Capacitor.isNativePlatform()) {
      await TextToSpeech.stop().catch(() => {});
      await TextToSpeech.speak({
        text: clean,
        lang: LANG,
        rate: currentRate,
        pitch: 1.0,
        volume: 1.0,
        category: 'ambient',
      });
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      await new Promise((resolve) => {
        const utt = new SpeechSynthesisUtterance(clean);
        utt.lang = LANG;
        utt.rate = currentRate;
        const voices = window.speechSynthesis.getVoices();
        const de = voices.find(v => v.lang && v.lang.toLowerCase().startsWith('de'));
        if (de) utt.voice = de;
        utt.onend = () => resolve();
        utt.onerror = () => resolve();
        window.speechSynthesis.speak(utt);
      });
    }
  } catch (err) {
    console.error('[TTS] speakGerman error:', err);
  }
}

/**
 * Stop any ongoing speech playback.
 */
export async function stopSpeech() {
  try {
    if (Capacitor.isNativePlatform()) {
      await TextToSpeech.stop().catch(() => {});
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch (err) {
    console.error('[TTS] stopSpeech error:', err);
  }
}
