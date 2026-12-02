// Before an image is uploaded, shrink it in the browser: at most 1600 px on
// the longest side, re-encoded as JPEG (or kept as PNG when it has
// transparency). Re-encoding also drops hidden metadata and applies the
// photo's rotation. The site still checks and cleans every upload itself,
// so without JavaScript uploads work the same, just larger.

(function () {
  const MAX_SIDE = 1600;
  const QUALITY = 0.85;

  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return file;
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) {
      bitmap.close();
      return file; // already small: the site strips its metadata
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + (type === "image/png" ? ".png" : ".jpg");
    return new File([blob], name, { type });
  }

  document.querySelectorAll("[data-image-field]").forEach((field) => {
    const input = field.querySelector("[data-image-input]");
    const preview = field.querySelector("[data-image-preview]");
    if (!input) return;
    let previewUrl = null;

    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (!file) {
        if (preview) preview.hidden = true;
        return;
      }
      try {
        const smaller = await shrink(file);
        if (smaller !== file && typeof DataTransfer === "function") {
          const transfer = new DataTransfer();
          transfer.items.add(smaller);
          input.files = transfer.files;
        }
        if (preview) {
          previewUrl = URL.createObjectURL(smaller);
          preview.src = previewUrl;
          preview.hidden = false;
        }
      } catch (err) {
        // Leave the original file in place: the site still checks it.
        console.warn("Could not shrink image", err);
      }
    });
  });
})();
