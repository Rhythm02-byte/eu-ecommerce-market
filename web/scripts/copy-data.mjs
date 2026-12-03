// Copies the star-schema CSVs that the pipeline exports (../powerbi) into the site's static data folder.
// Runs automatically before `npm run dev` and `npm run build`, so the site always shows the latest export.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "powerbi");
const target = join(here, "..", "public", "data");
const files = ["fact_observation.csv", "dim_country.csv", "dim_indicator.csv", "sources.csv"];

mkdirSync(target, { recursive: true });
for (const file of files) {
  const from = join(source, file);
  if (!existsSync(from)) {
    console.error(`Missing ${from}. Run the pipeline first: PYTHONPATH=src python -m eu_ecom.build`);
    process.exit(1);
  }
  copyFileSync(from, join(target, file));
}
console.log(`Copied ${files.length} CSVs from powerbi/ to web/public/data/`);
