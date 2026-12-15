// Point feedback (S2 D4): a click sound and vibration, both opt-in. The visual flash is CSS.
let audio: AudioContext | undefined;

export function playClick(): void {
  const Ctx = globalThis.AudioContext;
  if (!Ctx) return;
  audio ??= new Ctx();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.2, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.08);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.08);
}

/** Vibrates where supported (never on iOS Safari). */
export function vibrate(ms = 30): void {
  if (typeof navigator.vibrate === "function") navigator.vibrate(ms);
}
