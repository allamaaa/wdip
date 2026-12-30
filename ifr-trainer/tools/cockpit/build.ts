/** Writes the model of the cabin: npm run cockpit:build */
import { mkdirSync, writeFileSync } from "node:fs";
import { encodeModel, MODEL_FILE, MODEL_FOLDER } from "../../src/view/cockpit/modelFile.ts";
import { buildModel, sourceHash } from "./model.ts";

const started = Date.now(), { header, data } = encodeModel(await buildModel(process.argv.includes("--quick") ? 48 : undefined), sourceHash()), folder = new URL(`../../public/${MODEL_FOLDER}`, import.meta.url);
mkdirSync(folder, { recursive: true });
const text = `${JSON.stringify({ ...header, data: Buffer.from(data).toString("base64") }, null, 1)}\n`;
writeFileSync(new URL(MODEL_FILE, folder), text);
const sum = (key: "vertices" | "triangles"): number => header.meshes.reduce((n, m) => n + m[key], 0);
console.table(header.meshes.map(({ group, material, vertices, triangles }) => ({ group, material, vertices, triangles })));
console.log(`${header.meshes.length} meshes, ${sum("vertices")} vertices, ${sum("triangles")} triangles, ${(data.length / 1e6).toFixed(2)} MB (${(text.length / 1e6).toFixed(2)} MB as text), light on the panel ${header.panelLight.join(" ")}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
