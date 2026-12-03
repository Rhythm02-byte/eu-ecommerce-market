import "./style.css";
import { isMethodChange, mainChart, rankChart, smallChart } from "./charts";
import type { Data, Indicator, Observation } from "./data";
import { loadData, seriesFor } from "./data";
import { describeFlags, flagName, flagNote, formatDate, formatDiff, formatValue } from "./format";
import { readTokens } from "./tokens";

// Defaults agreed for the page: the longest series, which also shows both flag types and the 2020 survey change.
const DEFAULT_COUNTRY = "DE";
const DEFAULT_INDICATOR = "ind_bought_12m";
// Small multiples: four business-side and two consumer-side indicators with the widest coverage.
const MULTIPLE_KEYS = [
  "ent_esales", "ent_eturnover", "ent_websales_other_eu",
  "ind_bought_12m", "ind_buy_foreign", "ind_buy_national",
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: (Node | string)[] = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Small inline swatch that matches how the chart draws flagged values and method changes. */
function swatch(kind: "hollow" | "dashed"): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  svg.style.verticalAlign = "-1px";
  if (kind === "hollow") {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", "12"); c.setAttribute("cy", "6"); c.setAttribute("r", "4.5");
    c.setAttribute("fill", "none"); c.setAttribute("stroke", "currentColor"); c.setAttribute("stroke-width", "1.5");
    svg.append(c);
  } else {
    const l = document.createElementNS(ns, "line");
    l.setAttribute("x1", "1"); l.setAttribute("x2", "23"); l.setAttribute("y1", "6"); l.setAttribute("y2", "6");
    l.setAttribute("stroke", "currentColor"); l.setAttribute("stroke-width", "2"); l.setAttribute("stroke-dasharray", "4 3");
    svg.append(l);
  }
  return svg;
}

function main(data: Data) {
  const t = readTokens();
  const countrySelect = $<HTMLSelectElement>("country");
  const indicatorSelect = $<HTMLSelectElement>("indicator");
  const countries = data.countries.filter((c) => !c.isAggregate).sort((a, b) => a.name.localeCompare(b.name));
  const nameOf = new Map(data.countries.map((c) => [c.geo, c.name]));
  const indicatorOf = new Map(data.indicators.map((i) => [i.key, i]));
  const accessed = [...new Set(data.sources.map((s) => s.accessed))].sort();
  const accessedText = accessed.map(formatDate).join(" and ");
  const maxYear = Math.max(...data.observations.map((o) => o.year));

  // Controls
  countrySelect.append(...countries.map((c) => el("option", { value: c.geo, textContent: c.name })));
  for (const [side, heading] of [["business", "Businesses (10+ employees)"], ["consumer", "Consumers (aged 16–74)"]]) {
    const group = el("optgroup", { label: heading });
    group.append(...data.indicators.filter((i) => i.side === side).map((i) => el("option", { value: i.key, textContent: i.label })));
    indicatorSelect.append(group);
  }

  const params = new URLSearchParams(location.search);
  const pick = (value: string | null, valid: (v: string) => boolean, fallback: string) =>
    value && valid(value) ? value : fallback;
  countrySelect.value = pick(params.get("country"), (v) => countries.some((c) => c.geo === v), DEFAULT_COUNTRY);
  indicatorSelect.value = pick(params.get("indicator"), (v) => indicatorOf.has(v), DEFAULT_INDICATOR);

  $("as-of").textContent = `Data fetched from Eurostat on ${accessedText}. Latest year in the data: ${maxYear}.`;

  renderStatic(data, accessedText);

  let lastWidth = 0;
  const render = () => {
    const geo = countrySelect.value;
    const indicator = indicatorOf.get(indicatorSelect.value)!;
    const countryName = nameOf.get(geo)!;
    lastWidth = $("main-chart").clientWidth;

    const url = new URL(location.href);
    url.searchParams.set("country", geo);
    url.searchParams.set("indicator", indicator.key);
    history.replaceState(null, "", url);

    renderMain(data, indicator, geo, countryName, nameOf, select, accessedText, t);
    renderMultiples(data, geo, countryName, indicatorOf, accessedText, t);
    renderTable(data, indicator, geo, nameOf, select, accessedText, t);
  };
  /** Selecting a country from a chart works like choosing it in the menu. */
  function select(geo: string) {
    countrySelect.value = geo;
    render();
  }

  countrySelect.addEventListener("change", render);
  indicatorSelect.addEventListener("change", render);
  new ResizeObserver(() => {
    if ($("main-chart").clientWidth !== lastWidth) render();
  }).observe($("main-chart"));
  render();
}

/**
 * One-sentence result for the selection, computed from the CSV: the country's latest value,
 * its gap to the EU-27 average in the same year, and its rank among countries with data that year.
 */
function renderHeadline(data: Data, indicator: Indicator, geo: string, countryName: string) {
  const box = $("headline");
  const pct = indicator.unit.startsWith("%") ? "%" : "";
  const country = seriesFor(data, indicator.key, geo);
  const eu = seriesFor(data, indicator.key, data.euGeo);
  if (!country.length) {
    const lastEu = eu[eu.length - 1];
    box.replaceChildren(
      `Eurostat has no data for ${countryName} on this indicator.`,
      ...(lastEu ? [` The EU-27 average was ${formatValue(lastEu.value)}${pct} in ${lastEu.year}.`] : []),
    );
    return;
  }
  const latest = country[country.length - 1];
  const euSame = eu.find((o) => o.year === latest.year);
  const sameYear = data.observations.filter(
    (o) => o.series === indicator.key && o.year === latest.year && o.geo !== data.euGeo,
  );
  const rank = 1 + sameYear.filter((o) => o.value > latest.value).length;

  const parts: (Node | string)[] = [
    `${countryName}, ${latest.year}: `,
    el("strong", { className: "key-country", textContent: `${formatValue(latest.value)}${pct}` }),
  ];
  if (euSame) {
    const diff = latest.value - euSame.value;
    const gap = formatDiff(diff).replace(/^[+−]/, "");
    const comparison = gap === "0.00" ? "the same as" : `${gap} percentage points ${diff > 0 ? "above" : "below"}`;
    parts.push(`, ${comparison} the EU-27 average of ${formatValue(euSame.value)}${pct}`);
  }
  parts.push(`. Rank ${rank} of ${sameYear.length} EU countries with data that year (1 = highest).`);
  if (latest.flag) parts.push(` Eurostat flags this value: ${describeFlags(latest.flag)}.`);
  box.replaceChildren(...parts);
}

function renderMain(data: Data, indicator: Indicator, geo: string, countryName: string, nameOf: Map<string, string>, onSelect: (geo: string) => void, accessedText: string, t: ReturnType<typeof readTokens>) {
  $("chart-title").textContent = `${indicator.label}: ${countryName} and the EU-27 average`;
  renderHeadline(data, indicator, geo, countryName);
  const container = $("main-chart");
  container.replaceChildren(mainChart({ data, indicator, geo, countryName, nameOf, width: container.clientWidth, t, onSelect }));
  $("main-source").textContent =
    `Unit: ${indicator.unit}. Faint grey lines: the other EU countries; point at one to see which, click it to select it. Source: Eurostat, ${indicator.datasets.join(", ")} (accessed ${accessedText}).`;

  // Flag note, generated from the flags and method changes in the two highlighted series
  const highlighted: [string, Observation[]][] = [
    [countryName, seriesFor(data, indicator.key, geo)],
    ["EU-27", seriesFor(data, indicator.key, data.euGeo)],
  ];
  const byLetter = new Map<string, string[]>();
  const changes: string[] = [];
  for (const [name, points] of highlighted) {
    for (const p of points) {
      for (const letter of p.flag) byLetter.set(letter, [...(byLetter.get(letter) ?? []), `${name} ${p.year}`]);
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (a.dataset !== b.dataset) changes.push(`${name}: ${a.dataset} until ${a.year}, ${b.dataset} from ${b.year}`);
    }
  }
  const hasDashed = highlighted.some(([, pts]) => pts.some((p, i) => i > 0 && isMethodChange(pts[i - 1], p)));

  const note = $("flag-note");
  note.replaceChildren();
  if (!byLetter.size && !hasDashed) {
    note.append(el("p", { textContent: `No values for ${countryName} or the EU-27 average are flagged by Eurostat for this indicator.` }));
    return;
  }
  note.append(el("h3", { textContent: "How to read the flags" }));
  const dl = el("dl");
  for (const [letter, where] of [...byLetter].sort()) {
    dl.append(
      el("dt", {}, [swatch("hollow"), ` ${letter}`]),
      el("dd", {}, [`${capitalise(flagName(letter))}: ${flagNote(letter)} Here: ${where.join(", ")}.`]),
    );
  }
  if (hasDashed) {
    const why = ["the later value has a break flag (b)"];
    if (changes.length) why.push(`the values come from two different Eurostat datasets (${changes.join("; ")})`);
    dl.append(
      el("dt", {}, [swatch("dashed")]),
      el("dd", {}, [`Dashed segment: the method changed between these two years, because ${why.join(", or ")}. Read the change across it with care.`]),
    );
  }
  note.append(dl);
}

function renderMultiples(data: Data, geo: string, countryName: string, indicatorOf: Map<string, Indicator>, accessedText: string, t: ReturnType<typeof readTokens>) {
  $("multiples-title").replaceChildren(
    el("span", { className: "key-country", textContent: countryName }),
    " and the ",
    el("span", { className: "key-eu", textContent: "EU-27 average" }),
    ` on ${MULTIPLE_KEYS.length} indicators`,
  );
  const grid = $("multiples");
  grid.replaceChildren();
  const cells = MULTIPLE_KEYS.map((key) => {
    const cell = el("div", { className: "multiple" }, [el("h3", { textContent: indicatorOf.get(key)!.label })]);
    grid.append(cell);
    return cell;
  });
  // Measure after the cells are in the grid, so each chart fits its column
  MULTIPLE_KEYS.forEach((key, i) => {
    const chart = smallChart({ data, indicator: indicatorOf.get(key)!, geo, width: cells[i].clientWidth, t });
    cells[i].append(chart ?? el("p", { className: "empty", textContent: `No data for ${countryName}.` }));
  });
  const datasets = [...new Set(MULTIPLE_KEYS.flatMap((k) => indicatorOf.get(k)!.datasets))].sort();
  $("multiples-source").textContent = `Source: Eurostat, ${datasets.join(", ")} (accessed ${accessedText}).`;
}

function renderTable(data: Data, indicator: Indicator, geo: string, nameOf: Map<string, string>, onSelect: (geo: string) => void, accessedText: string, t: ReturnType<typeof readTokens>) {
  const rows = data.observations.filter((o) => o.series === indicator.key);
  const euYears = rows.filter((o) => o.geo === data.euGeo).map((o) => o.year);
  const year = euYears.length ? Math.max(...euYears) : Math.max(...rows.map((o) => o.year));
  const eu = rows.find((o) => o.geo === data.euGeo && o.year === year);
  const inYear = rows.filter((o) => o.year === year && o.geo !== data.euGeo).sort((a, b) => b.value - a.value);
  const withValue = new Set(inYear.map((o) => o.geo));
  const missing = data.countries.filter((c) => !c.isAggregate && !withValue.has(c.geo)).sort((a, b) => a.name.localeCompare(b.name));

  $("table-title").textContent = `Latest values, ${year}`;
  const lead = [
    `${indicator.label}, all EU countries with a value, highest first.`,
    `Unit: ${indicator.unit}. The vertical line is the EU-27 average; a grey line runs from it to each country.`,
    "Hollow markers are flagged values. Click a country to select it.",
  ];
  if (eu?.flag) lead.push(`The EU-27 value for ${year} is flagged ${describeFlags(eu.flag)}.`);
  if (missing.length) {
    lead.push(`No value for ${year}: ${missing.map((c) => c.name).join(", ")} (${missing.length} of ${missing.length + inYear.length} countries).`);
  }
  $("table-lead").textContent = lead.join(" ");

  const rank = $("rank-chart");
  rank.replaceChildren(rankChart({ rows: inYear, eu, geo, nameOf, unit: indicator.unit, width: rank.clientWidth, t, onSelect }));

  const tbody = $("latest-table").querySelector("tbody")!;
  tbody.replaceChildren(
    ...inYear.map((o) => {
      const tr = el("tr", {}, [
        el("td", { textContent: nameOf.get(o.geo) ?? o.geo }),
        el("td", { className: "num", textContent: formatValue(o.value) }),
        el("td", { className: "num", textContent: eu ? formatValue(eu.value) : "–" }),
        el("td", { className: "num", textContent: eu ? formatDiff(o.value - eu.value) : "–" }),
        el("td", { textContent: o.flag ? describeFlags(o.flag) : "" }),
      ]);
      if (o.geo === geo) {
        tr.className = "selected";
        tr.setAttribute("aria-current", "true");
      }
      return tr;
    }),
    ...missing.map((c) => {
      const tr = el("tr", {}, [
        el("td", { textContent: c.name }),
        el("td", { className: "num missing", textContent: "no data", colSpan: 3 }),
        el("td"),
      ]);
      if (c.geo === geo) {
        tr.className = "selected";
        tr.setAttribute("aria-current", "true");
      }
      return tr;
    }),
  );
  $("table-source").textContent = `Source: Eurostat, ${indicator.datasets.join(", ")} (accessed ${accessedText}).`;
}

/** Parts of the method section and footer that come from the data rather than fixed text. */
function renderStatic(data: Data, accessedText: string) {
  const datasetLinks = (target: HTMLElement) => {
    data.sources.forEach((s, i) => {
      if (i) target.append(", ");
      target.append(el("a", { href: s.url, textContent: s.dataset }));
    });
  };
  datasetLinks($("method-datasets"));

  const limits = $("limits");
  const euCount = data.countries.filter((c) => !c.isAggregate).length;
  const gaps: string[] = [];
  for (const ind of data.indicators) {
    const rows = data.observations.filter((o) => o.series === ind.key);
    const years = [...new Set(rows.map((o) => o.year))].sort((a, b) => a - b);
    const last = years[years.length - 1];
    const countriesInLast = new Set(rows.filter((o) => o.year === last && o.geo !== data.euGeo).map((o) => o.geo)).size;
    const parts: string[] = [];
    if (years.length < last - years[0] + 1) parts.push(`${years.length} survey years between ${years[0]} and ${last}`);
    else if (last < Math.max(...data.observations.map((o) => o.year))) parts.push(`data from ${years[0]} to ${last} only`);
    if (countriesInLast < euCount) parts.push(`${countriesInLast} of ${euCount} countries in ${last}`);
    if (parts.length) gaps.push(`${ind.label}: ${parts.join("; ")}`);
  }
  if (gaps.length) {
    limits.append(el("li", {}, [el("strong", { textContent: "Gaps in coverage." }), ` Not every indicator is measured every year or in every country. ${gaps.join(". ")}.`]));
  }

  // The unexplained German business drop noted in the README, with the values read from the data
  const de = seriesFor(data, "ent_esales", "DE");
  const from = de.find((o) => o.year === 2016);
  const to = de.find((o) => o.year === 2019);
  const flaggedBetween = de.some((o) => o.year > 2016 && o.year <= 2019 && o.flag.includes("b"));
  if (from && to && to.value < from.value && !flaggedBetween) {
    limits.append(el("li", {}, [
      el("strong", { textContent: "Unexplained drop." }),
      ` Germany's share of enterprises with e-commerce sales fell from ${formatValue(from.value)}% in 2016 to ${formatValue(to.value)}% in 2019. Eurostat doesn't flag a break there, and the cause hasn't been investigated.`,
    ]));
  }

  const footer = $("footer");
  footer.append("Source: Eurostat, datasets ");
  datasetLinks(footer);
  footer.append(`. Data fetched ${accessedText}. Licence: CC BY 4.0. Built from the star-schema export of the `);
  footer.append(el("a", { href: "https://github.com/Rhythm02-byte/eu-ecommerce-market", textContent: "eu-ecommerce-market" }), " pipeline.");
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

loadData()
  .then(main)
  .catch((err: unknown) => {
    document.querySelector(".page")!.prepend(
      el("p", { className: "error", textContent: `The data could not be loaded: ${err instanceof Error ? err.message : String(err)}` }),
    );
    console.error(err);
  });
