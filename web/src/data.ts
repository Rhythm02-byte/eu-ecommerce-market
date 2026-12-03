// Loads the star-schema CSVs exported by the pipeline (copied to public/data by scripts/copy-data.mjs).
// Nothing here creates or changes numbers: values are parsed from the CSV text as they are.
import { csvParse } from "d3-dsv";

export interface Observation {
  series: string;
  geo: string;
  year: number;
  value: number;
  /** Eurostat flag letters, e.g. "b" or "e"; empty when the value is unflagged. */
  flag: string;
  dataset: string;
}

export interface Indicator {
  key: string;
  label: string;
  side: string;
  unit: string;
  datasets: string[];
}

export interface Country {
  geo: string;
  name: string;
  isAggregate: boolean;
}

export interface Source {
  dataset: string;
  url: string;
  accessed: string;
}

export interface Data {
  observations: Observation[];
  indicators: Indicator[];
  countries: Country[];
  sources: Source[];
  /** geo code of the EU-27 average (the row marked is_aggregate in dim_country). */
  euGeo: string;
}

async function loadCsv(file: string) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!response.ok) throw new Error(`Could not load ${file} (HTTP ${response.status})`);
  return csvParse(await response.text());
}

export async function loadData(): Promise<Data> {
  const [fact, dimCountry, dimIndicator, sources] = await Promise.all([
    loadCsv("fact_observation.csv"),
    loadCsv("dim_country.csv"),
    loadCsv("dim_indicator.csv"),
    loadCsv("sources.csv"),
  ]);

  const observations = fact.map((r) => ({
    series: r.series_key!,
    geo: r.geo!,
    year: Number(r.year),
    value: Number(r.value),
    flag: r.flag ?? "",
    dataset: r.dataset!,
  }));
  const bad = observations.find((o) => !Number.isFinite(o.value) || !Number.isInteger(o.year));
  if (bad) throw new Error(`Unreadable row in fact_observation.csv: ${JSON.stringify(bad)}`);

  const countries = dimCountry.map((r) => ({
    geo: r.geo!,
    name: r.country!,
    isAggregate: r.is_aggregate === "True",
  }));
  const eu = countries.find((c) => c.isAggregate);
  if (!eu) throw new Error("dim_country.csv has no aggregate (EU-27 average) row");

  return {
    observations,
    countries,
    euGeo: eu.geo,
    indicators: dimIndicator.map((r) => ({
      key: r.series_key!,
      label: r.label!,
      side: r.side!,
      unit: r.unit!,
      datasets: r.datasets!.split(",").map((d) => d.trim()),
    })),
    sources: sources.map((r) => ({ dataset: r.dataset!, url: r.url!, accessed: r.accessed! })),
  };
}

/** Observations for one indicator and country, sorted by year. */
export function seriesFor(data: Data, indicator: string, geo: string): Observation[] {
  return data.observations
    .filter((o) => o.series === indicator && o.geo === geo)
    .sort((a, b) => a.year - b.year);
}
