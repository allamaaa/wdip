/** The instructor's map in a window of its own. It finds the simulator that runs in another window of the same browser. */
import { fetchFrom } from "../files.ts";
import { buildChart } from "../instructor/chart.ts";
import { InstructorClient } from "../instructor/client.ts";
import { CHANNEL, reportSchema } from "../instructor/messages.ts";
import { loadNavData, PRACTICE_NOTICE } from "../navdata/index.ts";
import { buildStations } from "../nav/stations.ts";
import { loadSceneryFile } from "../scenery/index.ts";
import { create } from "./elements.ts";
import { InstructorMap } from "./instructorMap.ts";
import { mapFooter } from "./mapFooter.ts";
import { watchForTouch } from "./touch.ts";

const SCENERY = "./scenery/v1/";

async function open(): Promise<void> {
  const readScenery = fetchFrom(SCENERY), [nav, scenery] = await Promise.all([loadNavData(fetchFrom("./navdata/v1/")), loadSceneryFile(readScenery)]);
  const channel = new BroadcastChannel(CHANNEL), client = new InstructorClient((request) => channel.postMessage(request));
  channel.addEventListener("message", ({ data }) => {
    const report = reportSchema.safeParse(data);
    if (report.success) client.receive(report.data, performance.now());
  });
  const map = new InstructorMap(buildChart(nav, buildStations(nav)), scenery, readScenery, client, mapFooter(nav, scenery));
  document.body.replaceChildren(map.element);
  const frame = (now: number): void => { map.draw(now); requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}

watchForTouch(() => document.documentElement.classList.add("touch"));
document.body.append(create("p", "loading", `${PRACTICE_NOTICE} Loading the map.`));
open().catch((error: unknown) => {
  document.body.replaceChildren(create("p", "loading", `Loading failed: ${error instanceof Error ? error.message : String(error)}. Reload the page.`));
});
