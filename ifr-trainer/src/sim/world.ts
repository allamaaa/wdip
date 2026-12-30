import type { NavData } from "../navdata/index.ts";
import { variationModel } from "../navdata/variation.ts";
import { buildStations } from "../nav/stations.ts";
import type { Ground } from "../scenery/ground.ts";
import type { World } from "./session.ts";

/** Everything around the aircraft, from the data files. */
export const buildWorld = (nav: NavData, ground: Ground): World =>
  ({ variationAt: variationModel(nav.waypoints), stations: buildStations(nav), groundAt: (at) => ground.elevation(at), covers: (at) => ground.covers(at) });
