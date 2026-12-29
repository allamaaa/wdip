/** The one sound output of the page. Browsers allow sound only after a click or a key press, so it is opened when first needed. */
let context: AudioContext | null = null;

export const audioIsOpen = (): boolean => context !== null;

export function openAudio(): AudioContext {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  return context;
}

/** Length and pitches of the alert. A choice: AC 23-17C asks for an aural warning, but gives no tone. */
export const ALERT = { seconds: 2, tonesHz: [950, 700], perToneSec: 0.125, volume: 0.15 } as const;

/** Sounds when the autopilot disconnects: two alternating tones, unlike Morse code. */
export function soundDisconnectAlert(): void {
  const audio = openAudio(), tone = audio.createOscillator(), gain = audio.createGain(), start = audio.currentTime + 0.01, end = start + ALERT.seconds;
  tone.type = "triangle";
  for (let i = 0; i * ALERT.perToneSec < ALERT.seconds; i++) tone.frequency.setValueAtTime(ALERT.tonesHz[i % 2]!, start + i * ALERT.perToneSec);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(ALERT.volume, start + 0.01);
  gain.gain.setValueAtTime(ALERT.volume, end - 0.02);
  gain.gain.linearRampToValueAtTime(0, end);
  tone.connect(gain).connect(audio.destination);
  tone.start(start);
  tone.stop(end);
}
