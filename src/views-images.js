// Pages and fragments for images: the review queue, image fields on forms,
// and showing an image with its review state.

import { escape as e } from "./lib/http.js";
import { imageUrl, canSee } from "./images.js";
import { reviewNav } from "./views.js";

const REASONS = {
  new_member: "New member",
  ai_doubtful: "Automatic check unsure",
  ai_unavailable: "Automatic check unavailable",
};

export const ACCEPT = "image/jpeg,image/png,image/webp";
export const IMAGE_HELP = "JPEG, PNG or WebP, up to 4 MB. Use your own photo, or an official promotional image.";

// An image if this viewer may see it, with a note while it awaits review.
export function figure(image, viewer, { alt, className = "item-image" }) {
  if (!canSee(image, viewer)) return "";
  const note = image.status === "pending" ? '<figcaption class="muted small">Waiting for a moderator to approve it. Only you and moderators can see it.</figcaption>' : "";
  return `<figure class="${className}"><img src="${e(imageUrl(image))}" alt="${e(alt)}" loading="lazy">${note}</figure>`;
}

// The image part of a form (the form needs enctype="multipart/form-data").
export function imageField({ name = "image", label = "Image", current = null, viewer, alt = "", error = null, removeName = "remove_image", removeLabel = "Remove the current image" }) {
  const preview = current ? figure(current, viewer, { alt, className: "thumb" }) : "";
  return `<div class="image-field" data-image-field>
  ${preview}
  <label><span class="label-text">${e(label)} <span class="muted">(optional)</span></span>
    <span class="muted small">${e(IMAGE_HELP)}</span>
    <input type="file" name="${e(name)}" accept="${ACCEPT}" data-image-input>
    ${error ? `<span class="field-error">${e(error)}</span>` : ""}</label>
  <img class="thumb" alt="" data-image-preview hidden>
  ${current ? `<label class="check"><input type="checkbox" name="${e(removeName)}" value="1"> ${e(removeLabel)}</label>` : ""}
</div>`;
}

export function reviewPage({ pending, done, flagCount = null }) {
  const rows = pending
    .map((img) => {
      const usedOn = img.item_id
        ? `Item: <a href="/items/${e(img.item_id)}">${e(img.item_name)}</a>`
        : img.profile_of
          ? `Profile photo of ${e(img.profile_of)}`
          : '<span class="muted">Not in use</span>';
      const scores = img.check_result
        ? Object.entries(JSON.parse(img.check_result))
            .map(([k, p]) => `${e(k)} ${Math.round(p * 100)}%`)
            .join(" · ")
        : "no automatic check";
      return `<li class="review-card">
  <img src="${e(imageUrl(img))}" alt="Image waiting for review" loading="lazy">
  <div>
    <p><strong>${e(REASONS[img.reason] ?? img.reason ?? "Held")}</strong> · uploaded by ${e(img.uploaded_by_name)} on ${e(img.created_at.slice(0, 10))}</p>
    <p class="muted small">${usedOn}<br>Automatic check: ${scores}</p>
    <div class="actions">
      <form method="post" action="/review/images/${e(img.id)}/approve"><button>Approve</button></form>
      <form method="post" action="/review/images/${e(img.id)}/reject"><button class="secondary">Reject</button></form>
    </div>
  </div>
</li>`;
    })
    .join("");
  return `<h1>Review</h1>${reviewNav("/review/images", { flagCount, imageCount: pending.length })}
${done ? `<p class="notice">Image ${e(done)}.</p>` : ""}
<p class="muted">Images from new members, and any the automatic check was unsure about, wait here. Rejecting deletes the image and takes it off the item or profile.</p>
${rows ? `<ul class="review-list">${rows}</ul>` : "<p>Nothing waiting. 🎉</p>"}`;
}
