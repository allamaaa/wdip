import type { AiracCycle } from "../airac.ts";

export type DatasetId = "cifp" | "nasr" | "dtpp";

export interface DatasetSource {
  readonly id: DatasetId;
  readonly title: string;
  readonly url: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Official FAA download locations for a cycle.
 *
 * URLs are built from the cycle date, as linked from the FAA's own download pages. The FAA edition API
 * (external-api.faa.gov/apra) is not used: on 2026-12-29 it still reported the 2026-11-26 edition as CURRENT.
 * What is downloaded is checked against the effective date inside each file, so a wrong guess cannot go unnoticed.
 */
export function datasetSources(cycle: AiracCycle): DatasetSource[] {
  const [year, month, day] = cycle.effectiveDate.split("-") as [string, string, string];
  return [
    {
      id: "cifp",
      title: "FAA Coded Instrument Flight Procedures (ARINC 424-18)",
      url: `https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_${year.slice(2)}${month}${day}.zip`,
    },
    {
      id: "nasr",
      title: "FAA NASR 28-Day Subscription (CSV)",
      url: `https://nfdc.faa.gov/webContent/28DaySub/extra/${day}_${MONTHS[Number(month) - 1]}_${year}_CSV.zip`,
    },
    {
      id: "dtpp",
      title: "FAA Digital Terminal Procedures Publication metafile",
      url: `https://aeronav.faa.gov/d-tpp/${cycle.id}/xml_data/d-tpp_Metafile.xml`,
    },
  ];
}

export const chartUrl = (cycle: AiracCycle, pdfFile: string): string => `https://aeronav.faa.gov/d-tpp/${cycle.id}/${pdfFile}`;
