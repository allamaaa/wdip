/** Plays the Morse identifiers of the stations that the receivers hear. */
import { morse, sentInSlot, SLOT_SEC } from "../nav/morse.ts";
import type { NavName, Radios } from "../nav/radios.ts";

const VOLUME = 0.12;
/** Short ramps, so that the tones do not click. */
const RAMP_SEC = 0.004;

interface Voice { readonly tone: OscillatorNode; readonly gain: GainNode; station: string; startSec: number; scheduled: string }

export class IdentAudio {
  #context: AudioContext | null = null;
  readonly #voices = new Map<NavName, Voice>();

  /** Call on every frame. `listening` is empty while the flight is paused. */
  update(radios: Radios, listening: ReadonlySet<NavName>): void {
    if (listening.size === 0 && !this.#context) return; // Browsers allow sound only after a click.
    const context = (this.#context ??= new AudioContext());
    if (context.state === "suspended") void context.resume();
    for (const name of ["nav1", "nav2"] as const) {
      const { ident, dmeIdent } = radios[name].reading, on = listening.has(name), now = context.currentTime;
      const station = on ? `${ident ?? ""}/${dmeIdent ?? ""}` : "";
      const voice = this.#voices.get(name) ?? this.#create(name, context);
      if (voice.station !== station) Object.assign(voice, { station, startSec: now + 0.05 });
      const slot = Math.max(0, Math.floor((now - voice.startSec) / SLOT_SEC));
      const wanted = station && `${station} ${slot}`;
      if (wanted === voice.scheduled) continue;
      voice.scheduled = wanted;
      const level = voice.gain.gain;
      level.cancelScheduledValues(now);
      level.setTargetAtTime(0, now, RAMP_SEC);
      const sending = station ? sentInSlot(slot, ident, dmeIdent) : null;
      if (!sending) continue;
      const start = Math.max(now + 0.02, voice.startSec + slot * SLOT_SEC);
      voice.tone.frequency.setValueAtTime(sending.toneHz, start);
      for (const t of morse(sending.ident)) {
        level.setTargetAtTime(VOLUME, start + t.startSec, RAMP_SEC);
        level.setTargetAtTime(0, start + t.startSec + t.lengthSec, RAMP_SEC);
      }
    }
  }

  #create(name: NavName, context: AudioContext): Voice {
    const tone = context.createOscillator(), gain = context.createGain();
    gain.gain.value = 0;
    tone.connect(gain).connect(context.destination);
    tone.start();
    const voice: Voice = { tone, gain, station: "", startSec: 0, scheduled: "" };
    this.#voices.set(name, voice);
    return voice;
  }
}
