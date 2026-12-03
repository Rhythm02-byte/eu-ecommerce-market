// Line charts with Observable Plot. Flag handling:
//  - a hollow marker = a value Eurostat flagged (any flag letter)
//  - a dashed segment = the method changed between the two years: the later value carries a "b"
//    (break) flag, or the values come from two different Eurostat datasets (e.g. the 2020 survey change)
import * as Plot from "@observablehq/plot";
import type { Data, Indicator, Observation } from "./data";
import { seriesFor } from "./data";
import { describeFlags, formatDiff, formatValue } from "./format";
import type { Tokens } from "./tokens";

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed: boolean;
}

export function isMethodChange(prev: Observation, next: Observation): boolean {
  return next.flag.includes("b") || prev.dataset !== next.dataset;
}

function segments(points: Observation[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    out.push({ x1: a.year, y1: a.value, x2: b.year, y2: b.value, dashed: isMethodChange(a, b) });
  }
  return out;
}

/** True when the indicator is not measured every year (then every observation gets a marker). */
function hasYearGaps(points: Observation[]): boolean {
  const years = [...new Set(points.map((p) => p.year))].sort((a, b) => a - b);
  return years.length > 0 && years.length < years[years.length - 1] - years[0] + 1;
}

/** Marks for one highlighted series: solid and dashed segments, plain and hollow markers. */
function seriesMarks(points: Observation[], color: string, width: number, showAllDots: boolean, t: Tokens) {
  const segs = segments(points);
  const dash = `${width * 2} ${width * 1.5}`;
  const plain = points.filter((p) => !p.flag);
  const flagged = points.filter((p) => p.flag);
  return [
    Plot.link(segs.filter((s) => !s.dashed), { x1: "x1", y1: "y1", x2: "x2", y2: "y2", stroke: color, strokeWidth: width }),
    Plot.link(segs.filter((s) => s.dashed), {
      x1: "x1", y1: "y1", x2: "x2", y2: "y2", stroke: color, strokeWidth: width, strokeDasharray: dash,
    }),
    showAllDots || points.length === 1
      ? Plot.dot(plain, { x: "year", y: "value", r: width + 0.5, fill: color })
      : null,
    Plot.dot(flagged, { x: "year", y: "value", r: width + 2, fill: t.bg, stroke: color, strokeWidth: 1.5 }),
  ];
}

function niceMax(values: number[]): number {
  const max = Math.max(...values);
  const step = max > 50 ? 10 : 5;
  return Math.ceil(max / step) * step;
}

function baseStyle(t: Tokens) {
  return { fontFamily: t.fontFamily, fontSize: t.fontXs, color: t.muted, background: "transparent", overflow: "visible" };
}

/** Whole-year ticks only (step 1, 2, 5 or 10), so a short series never repeats a year label. */
function yearTicks(min: number, max: number, maxCount: number): number[] {
  const step = [1, 2, 5, 10].find((s) => Math.floor(max / s) - Math.ceil(min / s) + 1 <= maxCount) ?? 10;
  const out: number[] = [];
  for (let y = Math.ceil(min / step) * step; y <= max; y += step) out.push(y);
  return out;
}

function textWidth(s: string, fontPx: number): number {
  return s.length * fontPx * 0.58; // rough average glyph width for a system sans-serif
}

export interface MainChartInput {
  data: Data;
  indicator: Indicator;
  geo: string;
  countryName: string;
  nameOf: Map<string, string>;
  width: number;
  t: Tokens;
  /** Called with a country's geo code when its grey line is clicked. */
  onSelect: (geo: string) => void;
}

type Named = Observation & { name: string };

/**
 * Hover and click on a Plot chart with a pointer tip: `pick` maps the pointed datum to a geo code
 * (or null), `highlight` marks it, and a click on a picked datum calls onSelect.
 */
function makeSelectable(chart: Element, pick: (d: Named | null) => string | null, highlight: (geo: string | null) => void, onSelect: (geo: string) => void) {
  let current: string | null = null;
  chart.addEventListener("input", () => {
    const next = pick((chart as Element & { value: Named | null }).value);
    if (next === current) return;
    current = next;
    highlight(next);
    (chart as SVGElement).style.cursor = next ? "pointer" : "";
  });
  chart.addEventListener("click", () => {
    if (current) onSelect(current);
  });
}

export function mainChart({ data, indicator, geo, countryName, nameOf, width, t, onSelect }: MainChartInput): Element {
  const all = data.observations.filter((o) => o.series === indicator.key);
  const country = seriesFor(data, indicator.key, geo);
  const eu = seriesFor(data, indicator.key, data.euGeo);
  const others = all.filter((o) => o.geo !== geo && o.geo !== data.euGeo);
  const sparse = hasYearGaps(all);
  const narrow = width < 560;
  const height = narrow ? t.chartHeightNarrow : t.chartHeight;
  const fontPx = parseFloat(t.fontSm);

  const xMin = Math.min(...all.map((o) => o.year));
  const xMax = Math.max(...all.map((o) => o.year));
  const yMax = niceMax(all.map((o) => o.value));
  const marginTop = 28;
  const marginBottom = 40;
  const plotHeight = height - marginTop - marginBottom;

  // Direct labels at the line ends, nudged apart when they would overlap
  const ends = [
    { ...country[country.length - 1], label: `${countryName} ${country.length ? formatValue(country[country.length - 1].value) : ""}`, color: t.accent, weight: t.weightSemibold },
    { ...eu[eu.length - 1], label: `EU-27 ${eu.length ? formatValue(eu[eu.length - 1].value) : ""}`, color: t.eu, weight: "400" },
  ].filter((e) => e.value !== undefined);
  const dys = ends.map(() => 0);
  if (ends.length === 2 && ends[0].year === ends[1].year) {
    const gapPx = (Math.abs(ends[0].value - ends[1].value) / yMax) * plotHeight;
    const minGap = fontPx * 1.3;
    if (gapPx < minGap) {
      const push = (minGap - gapPx) / 2;
      const countryOnTop = ends[0].value >= ends[1].value;
      dys[0] = countryOnTop ? -push : push;
      dys[1] = countryOnTop ? push : -push;
    }
  }
  const marginRight = Math.ceil(Math.max(...ends.map((e) => textWidth(e.label, fontPx)), 40)) + 14;

  const tipPoints: Named[] = [
    ...others.map((d) => ({ ...d, name: nameOf.get(d.geo) ?? d.geo })),
    ...country.map((d) => ({ ...d, name: countryName })),
    ...eu.map((d) => ({ ...d, name: "EU-27 average" })),
  ];
  const otherGeos = [...new Set(others.map((o) => o.geo))];

  const chart = Plot.plot({
    width,
    height,
    marginTop,
    marginBottom,
    marginLeft: 40,
    marginRight,
    style: baseStyle(t),
    ariaLabel: `${indicator.label}: ${countryName} compared with the EU-27 average, by year`,
    x: { label: "Year", labelAnchor: "center", labelArrow: "none", tickFormat: "d", ticks: yearTicks(xMin, xMax, narrow ? 4 : 8), domain: [xMin, xMax] },
    y: { label: indicator.unit, labelArrow: "none", domain: [0, yMax], ticks: narrow ? 4 : 6 },
    marks: [
      Plot.ruleY([0], { stroke: t.muted, strokeWidth: 1 }),
      // One mark per country, so a hovered line can be found by its class name
      ...otherGeos.map((g) =>
        Plot.line(others.filter((o) => o.geo === g), {
          x: "year", y: "value", stroke: t.context, strokeWidth: t.lineContext, className: `ctx-line ctx-${g}`,
        }),
      ),
      ...seriesMarks(eu, t.eu, t.lineEu, sparse, t),
      ...seriesMarks(country, t.accent, t.lineCountry, sparse, t),
      ...ends.map((e, i) =>
        Plot.text([e], {
          x: "year", y: "value", text: "label", textAnchor: "start", dx: 8, dy: dys[i],
          fill: e.color, fontWeight: e.weight, fontSize: t.fontSm,
        }),
      ),
      Plot.tip(tipPoints, Plot.pointerX({
        x: "year",
        y: "value",
        // Nearest year anywhere between two years, then the nearest line in that year
        maxRadius: (width - 40 - marginRight) / Math.max(1, xMax - xMin),
        title: (d: Named) =>
          `${d.name}, ${d.year}\n${formatValue(d.value)} (${indicator.unit})` +
          (d.flag ? `\nFlag: ${describeFlags(d.flag)}` : "") +
          `\nDataset: ${d.dataset}` +
          (d.geo !== geo && d.geo !== data.euGeo ? "\nClick to select this country" : ""),
        fontSize: t.fontSm,
        fill: t.bg,
        stroke: t.muted,
        pathFilter: "none", // Plot adds a drop shadow by default; the design rules ban shadows
      })),
    ],
  });

  makeSelectable(
    chart,
    (d) => (d && d.geo !== geo && d.geo !== data.euGeo ? d.geo : null),
    (g) => {
      chart.querySelector(".ctx-line.is-hovered")?.classList.remove("is-hovered");
      if (!g) return;
      const line = chart.querySelector(`.ctx-${g}`);
      if (!line) return;
      line.classList.add("is-hovered");
      [...chart.querySelectorAll(".ctx-line")].pop()?.after(line); // draw it above the other grey lines
    },
    onSelect,
  );
  return chart;
}

export interface SmallChartInput {
  data: Data;
  indicator: Indicator;
  geo: string;
  width: number;
  t: Tokens;
}

/** Selected country (accent) vs EU-27 (dark grey) for one indicator; null when the country has no data. */
export function smallChart({ data, indicator, geo, width, t }: SmallChartInput): Element | null {
  const country = seriesFor(data, indicator.key, geo);
  const eu = seriesFor(data, indicator.key, data.euGeo);
  if (!country.length) return null;
  const both = [...country, ...eu];
  const years = both.map((o) => o.year);
  const sparse = hasYearGaps(data.observations.filter((o) => o.series === indicator.key));

  return Plot.plot({
    width,
    height: t.chartSmallHeight,
    marginTop: 22,
    marginBottom: 32,
    marginLeft: 34,
    marginRight: 12,
    style: baseStyle(t),
    ariaLabel: `${indicator.label}: selected country compared with the EU-27 average`,
    x: { label: "Year", labelAnchor: "center", labelArrow: "none", tickFormat: "d", ticks: yearTicks(Math.min(...years), Math.max(...years), 5), domain: [Math.min(...years), Math.max(...years)] },
    y: { label: indicator.unit, labelArrow: "none", domain: [0, niceMax(both.map((o) => o.value))], ticks: 3 },
    marks: [
      Plot.ruleY([0], { stroke: t.muted, strokeWidth: 1 }),
      ...seriesMarks(eu, t.eu, t.lineEu - 0.25, sparse, t),
      ...seriesMarks(country, t.accent, t.lineCountry - 0.5, sparse, t),
    ],
  });
}

export interface RankChartInput {
  /** One observation per country for a single year. */
  rows: Observation[];
  eu: Observation | undefined;
  geo: string;
  nameOf: Map<string, string>;
  unit: string;
  width: number;
  t: Tokens;
  onSelect: (geo: string) => void;
}

/** Every country's value in one year, highest first, against a rule at the EU-27 average. */
export function rankChart({ rows, eu, geo, nameOf, unit, width, t, onSelect }: RankChartInput): Element {
  const named: Named[] = [...rows].sort((a, b) => b.value - a.value).map((o) => ({ ...o, name: nameOf.get(o.geo) ?? o.geo }));
  const fontPx = parseFloat(t.fontSm);
  const rowHeight = 22;
  const marginTop = 30;
  const marginBottom = 36;
  const marginLeft = Math.ceil(Math.max(...named.map((d) => textWidth(d.name, fontPx)))) + 12;
  const xMax = niceMax([...named.map((d) => d.value), ...(eu ? [eu.value] : [])]);
  const isSel = (d: Observation) => d.geo === geo;
  const others = named.filter((d) => !isSel(d));
  const selected = named.filter(isSel);
  const dot = (list: Named[], color: string, r: number) => [
    Plot.dot(list.filter((d) => !d.flag), { x: "value", y: "name", r, fill: color }),
    Plot.dot(list.filter((d) => d.flag), { x: "value", y: "name", r: r + 0.5, fill: t.bg, stroke: color, strokeWidth: 1.5 }),
  ];

  const chart = Plot.plot({
    width,
    height: marginTop + marginBottom + rowHeight * named.length,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight: 16,
    style: baseStyle(t),
    ariaLabel: `Every EU country's value, highest first, with the EU-27 average as a vertical rule`,
    x: { label: unit, labelAnchor: "center", labelArrow: "none", domain: [0, xMax], ticks: width < 560 ? 4 : 8, grid: true },
    y: { label: null, domain: named.map((d) => d.name), tickSize: 0, tickPadding: 8 },
    marks: [
      Plot.ruleX([0], { stroke: t.muted, strokeWidth: 1 }),
      // Gap from the EU-27 average to each country
      eu ? Plot.link(named, { x1: eu.value, x2: "value", y1: "name", y2: "name", stroke: t.context, strokeWidth: 2 }) : null,
      eu ? Plot.ruleX([eu.value], { stroke: t.eu, strokeWidth: t.lineEu }) : null,
      eu ? Plot.text([eu], {
        x: "value", frameAnchor: "top", dy: -18, text: (d: Observation) => `EU-27 ${formatValue(d.value)}${d.flag ? ` (${d.flag})` : ""}`,
        fill: t.eu, fontSize: t.fontSm, textAnchor: "middle",
      }) : null,
      ...dot(others, t.muted, 4),
      ...dot(selected, t.accent, 6),
      Plot.text(selected, {
        x: "value", y: "name", text: (d: Observation) => formatValue(d.value), dx: 10, textAnchor: "start",
        fill: t.accent, fontWeight: t.weightSemibold, fontSize: t.fontSm,
      }),
      Plot.tip(named, Plot.pointerY({
        x: "value",
        y: "name",
        title: (d: Named) =>
          `${d.name}: ${formatValue(d.value)}` +
          (eu ? `\n${formatDiff(d.value - eu.value)} pp against the EU-27 average` : "") +
          (d.flag ? `\nFlag: ${describeFlags(d.flag)}` : "") +
          (d.geo !== geo ? "\nClick to select this country" : ""),
        fontSize: t.fontSm,
        fill: t.bg,
        stroke: t.muted,
        pathFilter: "none",
      })),
    ],
  });

  makeSelectable(chart, (d) => (d && d.geo !== geo ? d.geo : null), () => {}, onSelect);
  // Bold the selected country's name on the axis
  const selName = selected[0]?.name;
  chart.querySelectorAll('g[aria-label="y-axis tick label"] text').forEach((n) => {
    if (n.textContent === selName) {
      n.setAttribute("font-weight", t.weightSemibold);
      n.setAttribute("fill", t.accent);
    }
  });
  return chart;
}
