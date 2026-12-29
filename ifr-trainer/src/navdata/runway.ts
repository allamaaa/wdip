/** "17R" -> "35L", "09" -> "27". */
export function reciprocalRunway(ident: string): string {
  const m = /^(\d{2})([LCR]?)$/.exec(ident);
  const number = Number(m?.[1]);
  if (!m || number < 1 || number > 36) throw new RangeError(`not a runway identifier: "${ident}"`);
  const other = String(((number + 17) % 36) + 1).padStart(2, "0");
  return other + ({ L: "R", R: "L", C: "C", "": "" }[m[2]!] ?? "");
}
