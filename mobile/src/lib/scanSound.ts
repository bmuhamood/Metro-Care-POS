// Reliable scan feedback: short, bundled WAV beep via expo-audio + haptic vibration.
// Plays even when the phone is in silent/vibrate mode (playsInSilentMode: true).
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

const BEEP_SOURCE = require('../../assets/scan-beep.wav');

let player: AudioPlayer | null = null;
let audioModeReady: Promise<void> | null = null;
let lastBeepAt = 0;

function ensureAudioMode(): Promise<void> {
  if (!audioModeReady) {
    audioModeReady = setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
      shouldPlayInBackground: false,
    }).catch((e) => {
      audioModeReady = null;
      throw e;
    });
  }
  return audioModeReady;
}

/** Play the scan beep and a short haptic pulse. Debounced to avoid rapid double beeps. */
export async function playScanBeep(success = true): Promise<void> {
  const now = Date.now();
  if (now - lastBeepAt < 220) return;
  lastBeepAt = now;

  try {
    await ensureAudioMode();
    if (!player) player = createAudioPlayer(BEEP_SOURCE);
    try { player.volume = 0.85; } catch { /* ignore */ }
    try { player.seekTo(0); } catch { /* first play starts at 0 */ }
    player.play();
  } catch (e) {
    console.warn('[scanSound] Audio playback failed:', e);
  }

  try {
    if (success) await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  } catch { /* haptics unsupported */ }
}
