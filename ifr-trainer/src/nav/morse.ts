/** Station identifiers in Morse code. Tones and sequence: FAA AIM 1-1-7 (1020 Hz for a VOR or localizer, 1350 Hz for a DME). */
const CODE: Readonly<Record<string, string>> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--",
  N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
};
const NAV_TONE_HZ = 1020, DME_TONE_HZ = 1350;
/** Length of a dot. The FAA sources used here give no speed: this is about 10 words a minute. */
const DOT_SEC = 0.12;
/** The DME sends its identifier about every 30 s, once for each three of the VOR or localizer. */
export const SLOT_SEC = 7.5;
const SLOTS = 4;

export interface Tone { readonly startSec: number; readonly lengthSec: number }

export function morse(ident: string): Tone[] {
  const tones: Tone[] = [];
  let t = 0;
  for (const letter of ident) {
    const code = CODE[letter];
    if (code === undefined) throw new RangeError(`no Morse code for "${letter}"`);
    for (const mark of code) {
      const lengthSec = DOT_SEC * (mark === "-" ? 3 : 1);
      tones.push({ startSec: t, lengthSec });
      t += lengthSec + DOT_SEC;
    }
    t += DOT_SEC * 2;
  }
  return tones;
}

export interface Sending { readonly ident: string; readonly toneHz: number }
/** What is heard in a slot of the 30-second cycle. The DME has the last one, and the VOR or localizer the others. */
export function sentInSlot(slot: number, ident: string | null, dmeIdent: string | null): Sending | null {
  if (dmeIdent !== null && slot % SLOTS === SLOTS - 1) return { ident: dmeIdent, toneHz: DME_TONE_HZ };
  return ident === null ? null : { ident, toneHz: NAV_TONE_HZ };
}
