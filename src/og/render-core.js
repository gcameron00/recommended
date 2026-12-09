// Shared by render.js (Worker) and test/og-node.mjs (Node).
export function renderWith(ResvgClass, fontBuffers, svg) {
  const resvg = new ResvgClass(svg, {
    fitTo: { mode: "original" },
    font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: "Inter" },
  });
  const png = resvg.render().asPng();
  resvg.free?.();
  return png;
}
