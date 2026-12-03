// Display helpers. Values in the CSV have at most 2 decimals, so 2 fixed decimals never hides precision.

export const formatValue = (v: number): string => v.toFixed(2);

/** Difference in percentage points with an explicit sign; uses a true minus sign. */
export function formatDiff(v: number): string {
  const s = Math.abs(v).toFixed(2);
  if (s === "0.00") return "0.00";
  return v > 0 ? `+${s}` : `−${s}`;
}

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Plain-English meaning of Eurostat flag letters. Only flags present in the data are ever shown. */
const FLAG_MEANINGS: Record<string, { name: string; note: string }> = {
  b: { name: "break in series", note: "Eurostat changed how this is measured, so compare values across this point with care." },
  e: { name: "estimated", note: "Eurostat estimated this value instead of measuring it directly." },
  p: { name: "provisional", note: "a first figure that Eurostat may still revise." },
  u: { name: "low reliability", note: "the sample behind this value is small, so treat it with caution." },
  d: { name: "definition differs", note: "this country measures it slightly differently from the standard definition." },
  c: { name: "confidential", note: "Eurostat withholds the exact value." },
};

export function flagName(letter: string): string {
  return FLAG_MEANINGS[letter]?.name ?? `Eurostat flag "${letter}"`;
}

export function flagNote(letter: string): string {
  return FLAG_MEANINGS[letter]?.note ?? "see Eurostat's list of flags for its meaning.";
}

/** "b, e" style description for a flag string like "be". */
export function describeFlags(flag: string): string {
  return [...flag].map((l) => `${l} (${flagName(l)})`).join(", ");
}
