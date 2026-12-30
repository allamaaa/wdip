/**
 * Standard service volumes: how far a station is guaranteed to be usable, by height above it. And how far a VOR is received.
 * FAA Aeronautical Information Manual, paragraph 1-1-8 and table 1-1-1.
 */

/** Greatest distance in nmi at a height in feet above the station, or 0 where it is not usable. */
export type ServiceVolume = (heightFt: number) => number;

/**
 * Radio line of sight over a smooth earth: 1.23 nmi times the root of the height in feet. The AIM gives the limit below 1,000 ft, and of a
 * DME below 12,900 ft, only as a graph or as "line of sight". An aircraft on the ground still receives a station on the same airport, so
 * the height counts as at least that of a 10 ft mast.
 */
export const lineOfSightNmi = (heightFt: number): number => 1.23 * Math.sqrt(Math.max(10, heightFt));

/** Bands of [up to and including this height, distance]. Above the last band the station is not usable. */
const bands = (...list: readonly (readonly [number, number])[]): ServiceVolume => (h) =>
  Math.min(lineOfSightNmi(h), list.find(([top]) => h <= top)?.[1] ?? 0);

export const SERVICE_VOLUMES: Readonly<Record<string, ServiceVolume>> = {
  T: bands([12000, 25]),
  L: bands([18000, 40]),
  H: bands([14500, 40], [18000, 100], [45000, 130], [60000, 100]),
  VL: bands([4999, 40], [18000, 70]),
  VH: bands([4999, 40], [14499, 70], [18000, 100], [45000, 130], [60000, 100]),
  DL: bands([18000, 130]),
  DH: bands([45000, 130], [60000, 100]),
  /** A DME that belongs to an ILS serves the area of its localizer. */
  ILS: bands([4500, 18]),
};

/** The FAA states the guaranteed distance of every class from this height above the station. */
const EDGE_FT = 1000;
/**
 * How far a VOR is really received. The service volume is only where the FAA guarantees the signal and keeps other stations off the
 * frequency: outside it "unreliable signals may be received", and the range grows with the height of the aircraft (AIM 1-1-3 and 1-1-8).
 *
 * Close to the horizon the direct wave and its reflection from the ground almost cancel. What is left grows with the height and falls with
 * the square of the distance, so it is as strong as on the guaranteed edge at 1,000 ft wherever the distance has grown with the root of the
 * height. For the classes L, H, VL and VH that is the line of sight, and for the weaker class T about two thirds of it.
 */
export const vorReception = (guaranteed: ServiceVolume): ServiceVolume => (h) =>
  Math.max(guaranteed(h), guaranteed(EDGE_FT) * Math.sqrt(Math.max(0, h) / EDGE_FT));
