// The Open Graph renderer for Node (tests and scripts/make-images.mjs): the
// same resvg WebAssembly and fonts the Worker bundles, loaded from disk.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { renderWith } from "../src/og/render-core.js";

const require = createRequire(import.meta.url);
const fontDir = new URL("../src/og/", import.meta.url);
const fonts = ["Inter-800ExtraBold.ttf", "Inter-500Medium.ttf"].map((f) => new Uint8Array(readFileSync(new URL(f, fontDir))));

let ready = null;
export async function renderNode(svg) {
  ready ??= initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
  await ready;
  return renderWith(Resvg, fonts, svg);
}
