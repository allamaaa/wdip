/**
 * Standard service volumes: how far a station is guaranteed to be usable, by height above it.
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
