// Open Graph cards (the picture shown when a page is shared): drawn as SVG
// here, without a layout engine, and turned into PNG by render.js. 1200×630,
// the size Facebook, LinkedIn, Slack, WhatsApp and iMessage expect.
//
// Text is wrapped using each character's width from the fonts (metrics.js).
// The fonts cover Latin scripts; other characters may not show.

import { BOLD, MEDIUM } from "./metrics.js";
import { iconPaths } from "../icons.js";

export const WIDTH = 1200;
export const HEIGHT = 630;

const INK = "#111111";
const INK_2 = "#3d3d3d";
const BG = "#f5f5f2";
const ACCENT = "#ff5a36";
const KICKER = "#c23a1b"; // the accent, darkened for small text on the light background
const STAR = "m16 6.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.4-5.8-3-5.8 3 1.1-6.4-4.7-4.6 6.5-.9z";
// The same eight hues as the site's illustrations (styles.css, .hue-N).
const HUES = [12, 38, 150, 190, 220, 265, 320, 85];

const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function textWidth(text, size, metrics = MEDIUM) {
  let w = 0;
  for (const ch of String(text)) w += metrics[ch.codePointAt(0)] ?? 0.6;
  return w * size;
}

// Breaks text into at most maxLines lines no wider than maxWidth. The last
// line gets an ellipsis if text is left over. Words too long for a line are
// cut.
export function wrap(text, { size, maxWidth, maxLines, metrics = MEDIUM }) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let line = "";
  let i = 0;
  for (; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (textWidth(next, size, metrics) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) {
      lines.push(line);
      if (lines.length === maxLines) break;
      line = "";
      i--;
      continue;
    }
    // One word wider than the line: cut it.
    let cut = "";
    for (const ch of words[i]) {
      if (textWidth(cut + ch, size, metrics) > maxWidth) break;
      cut += ch;
    }
    lines.push(cut);
    if (lines.length === maxLines) break;
    words[i] = words[i].slice(cut.length);
    i--;
  }
  if (lines.length < maxLines && line) lines.push(line);
  else if (line || i < words.length) {
    let last = lines[maxLines - 1];
    while (last && textWidth(`${last}…`, size, metrics) > maxWidth) {
      last = last.includes(" ") ? last.slice(0, last.lastIndexOf(" ")) : last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

// The biggest title size (of a few) that fits in maxLines.
function fitTitle(title, maxWidth, sizes, maxLines) {
  for (const size of sizes) {
    const lines = wrap(title, { size, maxWidth, maxLines: 99, metrics: BOLD });
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes.at(-1);
  return { size, lines: wrap(title, { size, maxWidth, maxLines, metrics: BOLD }) };
}

const text = (x, y, size, weight, fill, content, extra = "") =>
  `<text x="${x}" y="${y}" font-family="Inter" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(content)}</text>`;

const logo = (x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size / 32})"><rect width="32" height="32" rx="9" fill="${ACCENT}"/><path d="${STAR}" fill="${INK}"/></g>`;

const brand = (x, y, siteName) => `${logo(x, y, 52)}${text(x + 68, y + 38, 34, 800, INK, siteName)}`;

// The right-hand picture: the item's photo, or its category's icon on a
// colour, like the site's illustrations.
function picture({ image, hueIndex, iconName }, x) {
  const w = WIDTH - x;
  if (image) {
    return `<clipPath id="pic"><rect x="${x}" y="0" width="${w}" height="${HEIGHT}"/></clipPath>
<image href="${image}" x="${x}" y="0" width="${w}" height="${HEIGHT}" preserveAspectRatio="xMidYMid slice" clip-path="url(#pic)"/>`;
  }
  const h = HUES[hueIndex % HUES.length];
  const icon = 220;
  return `<defs><linearGradient id="art" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="hsl(${h}, 65%, 80%)"/><stop offset="1" stop-color="hsl(${h + 40}, 60%, 70%)"/></linearGradient></defs>
<rect x="${x}" y="0" width="${w}" height="${HEIGHT}" fill="url(#art)"/>
<g transform="translate(${x + (w - icon) / 2} ${(HEIGHT - icon) / 2}) scale(${icon / 24})" fill="none" stroke="hsl(${h}, 45%, 25%)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85">${iconPaths(iconName)}</g>`;
}

// An item's card: the site's name, category and town, the item's name, how
// many members recommend it, and its picture.
export function itemCardSvg({ siteName, name, kicker, count, image = null, hueIndex = 0, iconName = "tag" }) {
  const pad = 64;
  const split = 660;
  const maxWidth = split - pad * 2;
  const { size, lines } = fitTitle(name, maxWidth, [80, 68, 58, 50], 4);
  const lineHeight = Math.round(size * 1.08);
  const kickerLine = wrap(String(kicker ?? "").toUpperCase(), { size: 26, maxWidth, maxLines: 1 })[0] ?? "";
  // The title block sits in the middle of the space between brand and footer.
  const top = 150;
  const bottom = HEIGHT - 130;
  const blockHeight = (kickerLine ? 52 : 0) + lines.length * lineHeight;
  let y = top + Math.max(0, (bottom - top - blockHeight) / 2);
  const parts = [];
  if (kickerLine) {
    parts.push(text(pad, y + 26, 26, 500, KICKER, kickerLine, ' letter-spacing="2"'));
    y += 52;
  }
  for (const line of lines) {
    y += lineHeight;
    parts.push(text(pad, y - Math.round(size * 0.22), size, 800, INK, line, ' letter-spacing="-1.5"'));
  }
  const recs = count === 1 ? "Recommended by 1 member" : `Recommended by ${count} members`;
  const footer = count
    ? `<g transform="translate(${pad} ${HEIGHT - pad - 34}) scale(1.4)" fill="${ACCENT}"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></g>${text(pad + 46, HEIGHT - pad - 6, 30, 500, INK_2, recs)}`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<rect width="${WIDTH}" height="${HEIGHT}" fill="${BG}"/>
${picture({ image, hueIndex, iconName }, split)}
${brand(pad, pad, siteName)}
${parts.join("\n")}
${footer}
</svg>`;
}

// The site's own card, for every page that isn't an item.
export function siteCardSvg({ siteName, tagline, note }) {
  const mark = 150;
  const cx = WIDTH / 2;
  const centred = (y, size, weight, fill, content) => {
    const w = textWidth(content, size, weight === 800 ? BOLD : MEDIUM);
    return text(Math.round(cx - w / 2), y, size, weight, fill, content);
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<rect width="${WIDTH}" height="${HEIGHT}" fill="${BG}"/>
<rect y="${HEIGHT - 16}" width="${WIDTH}" height="16" fill="${ACCENT}"/>
${logo(cx - mark / 2, 120, mark)}
${centred(380, 96, 800, INK, siteName)}
${centred(450, 38, 500, INK_2, tagline)}
${centred(510, 28, 500, "#646464", note)}
</svg>`;
}
