/**
 * Assembles the progress website: the page from site/, with the production build of the simulator in sim/.
 * Run `npm run site`. The approach plate PDFs are left out: the simulator does not show them yet.
 */
import { cpSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (!existsSync(`${root}dist/index.html`)) throw new Error("dist/ is missing: run `npm run build` first");
rmSync(`${root}dist-site`, { recursive: true, force: true });
cpSync(`${root}site`, `${root}dist-site`, { recursive: true });
cpSync(`${root}dist`, `${root}dist-site/sim`, { recursive: true, filter: (path) => !path.includes("/plates") });
console.log("dist-site/ is ready");
