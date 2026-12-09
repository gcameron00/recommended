// Makes the site's static images from the same drawing code as the item
// cards: the default sharing card and the home-screen icons. Run after
// changing the logo, colours or tagline, and commit the results:
//
//   npm run make-images
//
// Needs the dev dependencies (npm ci).

import { writeFileSync } from "node:fs";
import { renderNode } from "../test/og-node.mjs";
import { siteCardSvg } from "../src/og/card.js";
import { SITE_NAME } from "../src/email.js";
import { TAGLINE } from "../src/og.js";

const pub = new URL("../public/", import.meta.url);
const STAR = "m16 6.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.4-5.8-3-5.8 3 1.1-6.4-4.7-4.6 6.5-.9z";

// The logo mark as a square icon. `full`: coral to the edges (iOS and
// Android round the corners themselves; "maskable" icons are cropped to a
// circle; the star stays well inside it). Otherwise the rounded mark,
// as in the favicon. The star keeps the favicon's size either way.
function iconSvg(size, { full }) {
  const star = 0.8;
  const offset = (32 - 32 * star) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
<rect width="32" height="32" rx="${full ? 0 : 9}" fill="#ff5a36"/>
<g transform="translate(${offset} ${offset}) scale(${star})"><path d="${STAR}" fill="#111"/></g>
</svg>`;
}

const files = {
  "assets/og-card.png": siteCardSvg({ siteName: SITE_NAME, tagline: TAGLINE, note: "No scores, no ads, no negative reviews." }),
  "apple-touch-icon.png": iconSvg(180, { full: true }),
  "assets/icon-192.png": iconSvg(192, { full: false }),
  "assets/icon-512.png": iconSvg(512, { full: false }),
  "assets/icon-maskable-512.png": iconSvg(512, { full: true }),
};
for (const [path, svg] of Object.entries(files)) {
  writeFileSync(new URL(path, pub), await renderNode(svg));
  console.log("wrote public/" + path);
}
