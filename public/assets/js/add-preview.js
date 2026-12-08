// The add form's preview card: the name, note and picture update as the
// member types or chooses a picture. Without JavaScript the card shows what
// the page was sent with.
(() => {
  const form = document.querySelector("[data-add-form]");
  const card = document.querySelector("[data-preview]");
  if (!form || !card) return;
  const nameOut = card.querySelector("[data-preview-name]");
  const noteOut = card.querySelector("[data-preview-note]");
  const placeholder = nameOut.textContent;
  const name = form.querySelector("#f-name");
  const note = form.querySelector("[data-note]");
  const file = form.querySelector("[data-image-input]");

  const showName = () => {
    nameOut.textContent = name.value.trim() || placeholder;
  };
  const showNote = () => {
    const text = note.value.trim();
    noteOut.textContent = text ? `“${text}”` : "";
    noteOut.hidden = !text;
  };
  let url = null;
  const showPicture = () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(chosen);
    let pic = card.querySelector(".card-pic");
    const img = document.createElement("img");
    img.alt = "";
    img.src = url;
    const fresh = document.createElement("span");
    fresh.className = "card-pic";
    fresh.append(img);
    pic.replaceWith(fresh);
  };

  if (name) name.addEventListener("input", showName);
  if (note) note.addEventListener("input", showNote);
  if (file) file.addEventListener("change", showPicture);
})();
