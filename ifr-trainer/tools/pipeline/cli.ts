import { parseArgs } from "node:util";
import { runBuild } from "./build/build.ts";
import { cycleAt, cycleById } from "./airac.ts";
import { loadRegion } from "./config.ts";
import { writeExtract } from "./extract.ts";
import { fetchCycle } from "./fetch/fetch.ts";
import { runVerify } from "./verify/verify.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { cycle: { type: "string" }, "accept-reissue": { type: "boolean", default: false } },
});

const commands: Record<string, () => void | Promise<void>> = {
  fetch: () => {
    const now = new Date();
    const cycle = values.cycle ? cycleById(values.cycle) : cycleAt(now);
    return fetchCycle(cycle, loadRegion(), now.toISOString().slice(0, 10), values["accept-reissue"]);
  },
  extract: () => writeExtract(loadRegion()),
  build: runBuild,
  verify: runVerify,
};

const command = commands[positionals[0] ?? ""];
if (!command || positionals.length !== 1) {
  console.error(`usage: cli.ts <${Object.keys(commands).join("|")}> [--cycle YYNN] [--accept-reissue]`);
  process.exitCode = 2;
} else {
  try {
    await command();
  } catch (e) {
    console.error(`\nFAILED: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
