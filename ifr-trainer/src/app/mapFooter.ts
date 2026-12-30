import { PRACTICE_NOTICE, type NavData } from "../navdata/index.ts";
import type { SceneryFile } from "../scenery/schema.ts";
import { create } from "./elements.ts";

/** Purpose and age of what the map shows. */
export function mapFooter({ manifest }: NavData, { imagery }: SceneryFile): HTMLElement[] {
  return [
    create("p", "source", PRACTICE_NOTICE),
    create("p", "source", `FAA data cycle ${manifest.cycle}, valid ${manifest.effectiveDate} to ${manifest.expirationDate}.${imagery ? ` Photographs: ${imagery.title.split(".")[0]}.` : ""}`),
  ];
}
