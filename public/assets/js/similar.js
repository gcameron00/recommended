// On the "add" form: as the name (or link, or a book's author or an album's
// artist) is typed,
// show items already on the site that may be the same thing, so the member
// can recommend one of those instead. The site checks again when the form is sent, so this is
// only a head start.

(function () {
  const box = document.querySelector("[data-similar]");
  const name = document.querySelector("[data-similar-name]");
  const url = document.querySelector("input[name=url]");
  const author = document.querySelector("[data-similar-author]");
  if (!box || !name) return;
  let timer = null;
  let last = "";

  async function check() {
    const q = name.value.trim();
    const link = url ? url.value.trim() : "";
    const by = author ? author.value.trim() : "";
    const key = `${q}|${link}|${by}`;
    if (key === last) return;
    last = key;
    if (q.length < 3) {
      box.hidden = true;
      return;
    }
    try {
      const params = new URLSearchParams({ category: box.dataset.category, name: q, url: link, author: by });
      const res = await fetch(`/api/similar?${params}`, { headers: { Accept: "application/json" } });
      if (!res.ok) return;
      const { results } = await res.json();
      box.replaceChildren();
      if (!results.length) {
        box.hidden = true;
        return;
      }
      const p = document.createElement("p");
      p.textContent = "Already here? You can recommend one of these instead:";
      const ul = document.createElement("ul");
      for (const item of results) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `/items/${encodeURIComponent(item.id)}`;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = item.name;
        li.append(a, ` (${item.reasons.join(", ")}${item.rec_count ? `, ★ ${item.rec_count}` : ""})`);
        ul.append(li);
      }
      box.append(p, ul);
      box.hidden = false;
    } catch {
      // The hint is optional; the site checks again on submit.
    }
  }

  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 400);
  };
  name.addEventListener("input", later);
  if (url) url.addEventListener("input", later);
  if (author) author.addEventListener("input", later);
})();
