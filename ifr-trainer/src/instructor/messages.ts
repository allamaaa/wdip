/**
 * What the simulator and an instructor's map say to each other. The map never touches the flight itself, so it can be in the same page or in another
 * window, and later on another device. Everything that arrives from outside the page is checked against these schemas.
 */
import { z } from "zod";

/** Name of the channel between the windows of one browser. */
export const CHANNEL = "ifr-trainer.instructor.v1";

const position = z.strictObject({ latDeg: z.number().min(-90).max(90), lonDeg: z.number().min(-180).max(180) });
const simulator = z.string().min(1).max(64);

/** One quantity at a time. Headings are magnetic, with the present variation at the aircraft: what its compass shows. */
const changeSchema = z.union([
  z.strictObject({ position }),
  z.strictObject({ headingMagDeg: z.number().min(0).max(360) }),
  z.strictObject({ altitudeFtMsl: z.number().min(-1500).max(60000) }),
  z.strictObject({ groundSpeedKt: z.number().min(0).max(1000) }),
]);
export type Change = z.infer<typeof changeSchema>;

export const requestSchema = z.discriminatedUnion("kind", [
  /** Sent every second while a map is open. It names the part of the track that the map already has. */
  z.strictObject({ kind: z.literal("hello"), to: simulator.nullable(), trail: z.strictObject({ version: z.number().int(), count: z.number().int().min(0) }) }),
  z.strictObject({ kind: z.literal("change"), to: simulator, id: z.number().int(), change: changeSchema }),
  z.strictObject({ kind: z.literal("pause"), to: simulator, paused: z.boolean() }),
  z.strictObject({ kind: z.literal("clearTrail"), to: simulator }),
]);
export type Request = z.infer<typeof requestSchema>;

const aircraftSchema = z.strictObject({
  status: z.enum(["running", "paused", "crashed"]),
  position,
  headingTrueDeg: z.number(),
  /** Present magnetic variation at the aircraft, east positive. */
  variationEastDeg: z.number(),
  altitudeFtMsl: z.number(),
  groundSpeedKt: z.number(),
  onGround: z.boolean(),
});
export type AircraftReport = z.infer<typeof aircraftSchema>;

const trailPointSchema = z.strictObject({ latDeg: z.number(), lonDeg: z.number(), altitudeFt: z.number(), timeSec: z.number(), start: z.boolean() });

export const reportSchema = z.discriminatedUnion("kind", [
  /** `aircraft` is null before the first flight. `hidden`: the browser does not run the simulator while its window cannot be seen. */
  z.strictObject({ kind: z.literal("aircraft"), from: simulator, hidden: z.boolean(), aircraft: aircraftSchema.nullable() }),
  /** Points of the track from number `at` on. */
  z.strictObject({ kind: z.literal("trail"), from: simulator, version: z.number().int(), at: z.number().int().min(0), points: z.array(trailPointSchema) }),
  /** `refused` says why nothing has changed. `note` says what the instructor should know about a change that was made. */
  z.strictObject({ kind: z.literal("answer"), from: simulator, id: z.number().int(), refused: z.string().nullable(), note: z.string().nullable() }),
]);
export type Report = z.infer<typeof reportSchema>;
