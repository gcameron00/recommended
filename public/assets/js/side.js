// The sidebar can be full (icons and words) or folded to its icons. Tablets start
// with the rail and computers with the full sidebar; the button at its foot
// switches, and the choice is kept in this browser (localStorage, never sent
// to the site). Loaded in <head>, not deferred, so the page is drawn the
// right way first time.
(() => {
  const root = document.documentElement;
  const KEY = "gs-sidebar";
  const narrow = window.matchMedia("(max-width: 1079px)");
  const chosen = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  const apply = () => {
    const choice = chosen();
    root.classList.toggle("side-rail", choice ? choice === "rail" : narrow.matches);
  };
  apply();

  document.addEventListener("DOMContentLoaded", () => {
    const button = document.querySelector("[data-side-toggle]");
    if (!button) return;
    const label = button.querySelector("span");
    const show = () => {
      const rail = root.classList.contains("side-rail");
      button.setAttribute("aria-expanded", String(!rail));
      button.setAttribute("aria-label", rail ? "Expand the menu" : "Collapse the menu");
      button.title = rail ? "Expand the menu" : "Collapse the menu";
      if (label) label.textContent = rail ? "Expand" : "Collapse";
      // Folded, the words are hidden: show each one as a tooltip instead.
      for (const link of document.querySelectorAll(".side-nav a, .side .side-add")) {
        const word = link.querySelector("span")?.textContent ?? "";
        if (rail) link.title = word;
        else link.removeAttribute("title");
      }
    };
    show();
    button.hidden = false;
    button.addEventListener("click", () => {
      const rail = !root.classList.contains("side-rail");
      try {
        localStorage.setItem(KEY, rail ? "rail" : "full");
      } catch {
        // Private browsing: it still switches, just isn't remembered.
      }
      root.classList.toggle("side-rail", rail);
      show();
    });
    // Rotating a tablet, or resizing a window, follows the default unless
    // the member has chosen.
    narrow.addEventListener("change", () => {
      apply();
      show();
    });
  });
})();
