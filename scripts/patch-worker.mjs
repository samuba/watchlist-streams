import fs from "node:fs";
import path from "node:path";

const workerPath = path.resolve(".svelte-kit/cloudflare/_worker.js");
const exportLine =
  'export { ListImporter } from "../../src/lib/server/importer-do.js";\n';

const source = fs.readFileSync(workerPath, "utf8");
if (!source.includes(exportLine.trim())) {
  fs.writeFileSync(workerPath, source + "\n" + exportLine);
}
