import type { LatLon } from "../geo/geodesy.ts";
import { DEG, normalize180 } from "../units/angles.ts";

const EARTH_RATE_DEG_SEC = 360 / 86164.0905;

/**
 * How much the indication of a free directional gyro falls. It keeps its direction in space while the earth turns below it, and while meridians
 * converge along the way east or west. In the United States that is about 15 deg/h times the sine of the latitude: near 11 deg/h here.
 */
export const gyroDriftDeg = (from: LatLon, to: LatLon, dtSec: number): number =>
  (EARTH_RATE_DEG_SEC * dtSec + normalize180(to.lonDeg - from.lonDeg)) * Math.sin(to.latDeg * DEG);
