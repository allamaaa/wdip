import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadNavData, requireValue } from "../../src/navdata/index.ts";
import { paths } from "../../tools/pipeline/config.ts";

const read = async (name: string): Promise<ArrayBuffer> => new Uint8Array(readFileSync(path.join(paths.output, name))).buffer;
const altered = (target: string, change: (text: string) => string) => async (name: string): Promise<ArrayBuffer> => {
  const bytes = await read(name);
  return name === target ? new TextEncoder().encode(change(new TextDecoder().decode(bytes))).buffer : bytes;
};

describe("navigation data loader", () => {
  it("loads the generated files", async () => {
    const data = await loadNavData(read);
    expect([...data.airports.keys()]).toEqual(["KGFK", "KFAR"]);
    expect(data.navaids.cycle).toBe(data.manifest.cycle);
  });
  it("refuses a file that does not match the manifest", async () => {
    await expect(loadNavData(altered("navaids.json", (t) => t.replace("114300", "114350")))).rejects.toThrow(/navaids.json does not match the manifest/);
  });
  it("refuses another format version", async () => {
    await expect(loadNavData(altered("manifest.json", (t) => t.replace(/"schemaVersion": "[^"]+"/, '"schemaVersion": "9.0.0"')))).rejects.toThrow(/format version 9.0.0/);
  });
  it("gives the reason when an unavailable value is required", () => {
    expect(() => requireValue({ method: "unavailable", reason: "not published" }, "the width")).toThrow("the width is unavailable: not published");
  });
});
