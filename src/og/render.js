// Turns an SVG card into PNG with resvg (WebAssembly), in the Worker.
// Wrangler bundles the .wasm as a WebAssembly module and the fonts as
// ArrayBuffers (the [[rules]] in wrangler.toml). Tests and scripts use
// test/og-node.mjs instead, which loads the same files in Node.

import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import bold from "./Inter-800ExtraBold.ttf";
import medium from "./Inter-500Medium.ttf";
import { renderWith } from "./render-core.js";

let ready = null;
const fonts = [new Uint8Array(bold), new Uint8Array(medium)];

export async function render(svg) {
  ready ??= initWasm(wasm);
  await ready;
  return renderWith(Resvg, fonts, svg);
}
