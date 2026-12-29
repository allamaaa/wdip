import { readFileSync } from "node:fs";
import path from "node:path";
import { loadNavData } from "../src/navdata/index.ts";
import { buildStations } from "../src/nav/stations.ts";
import { paths } from "../tools/pipeline/config.ts";

/** The generated data, and the stations built from it. */
export const nav = await loadNavData(async (name) => new Uint8Array(readFileSync(path.join(paths.output, name))).buffer);
export const stations = buildStations(nav);
