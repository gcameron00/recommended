// Tidying a wine's name (issue #44). Kept apart from src/scan.js so that
// src/scan-rules.js can use it without a circular import.

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

// A wine's name without the vintage, bottle size or producer, so every
// vintage is one item: "2022 Iconti Merlot Ticino DOC Riserva Tamborini"
// (producer Tamborini) → "Iconti Merlot Ticino DOC Riserva";
// "Barolo DOCG 2019 Pio Cesare 75cl" → "Barolo DOCG".
export function wineName(name, producer = "") {
  const original = clean(name);
  let n = original
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:cl|ml|l|lt|liter|litre)\b\.?/gi, " ")
    .replace(/\b(?:magnum|doppelmagnum|jeroboam|halbflasche|demi-bouteille|bouteille)\b/gi, " ")
    .replace(/(^|\s|\()(?:19[0-9]{2}|20[0-9]{2})(?=\s|\)|,|$)/g, "$1 ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,|–-]+|[\s,|–-]+$/g, "")
    .trim();
  const p = clean(producer);
  if (p) {
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const without = n.replace(new RegExp(`^${esc}[\\s,–-]+|[\\s,–-]+${esc}$`, "i"), "").trim();
    if (without && without !== n) n = without;
  }
  return n || original;
}
