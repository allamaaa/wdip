import { parseArgs } from "node:util";
import { buildScenery, verifyScenery } from "./build.ts";
import { loadConfig } from "./config.ts";
import { fetchScenery } from "./fetch.ts";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { update: { type: "boolean", default: false } } });
const commands: Record<string, () => Promise<void>> = {
  fetch: () => fetchScenery(loadConfig(), new Date().toISOString().slice(0, 10), values.update),
  build: buildScenery,
  verify: verifyScenery,
};
const command = commands[positionals[0] ?? ""];
if (!command || positionals.length !== 1) {
  console.error(`usage: cli.ts <${Object.keys(commands).join("|")}> [--update]`);
  process.exitCode = 2;
} else {
  try {
    await command();
  } catch (e) {
    console.error(`\nFAILED: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
