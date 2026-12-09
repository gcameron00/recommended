// "My top 5": put picks in order by dragging a row's handle (mouse, pen or
// touch) or with its ↑ and ↓ buttons. Each change is saved at once. Without
// this script the ↑ and ↓ buttons still work as forms.

(function () {
  const lists = document.querySelectorAll("ol[data-reorder]");
  if (!lists.length) return;

  const status = document.createElement("p");
  status.className = "vh";
  status.setAttribute("role", "status");
  document.body.append(status);

  const rows = (list) => [...list.children].filter((li) => li.dataset.id);
  const order = (list) => rows(list).map((li) => li.dataset.id).join(",");

  // Only the first row can't go up and only the last can't go down.
  function refresh(list) {
    const all = rows(list);
    all.forEach((li, n) => {
      li.querySelector('[data-move="up"]').disabled = n === 0;
      li.querySelector('[data-move="down"]').disabled = n === all.length - 1;
    });
  }

  async function save(list) {
    const body = new URLSearchParams({ category: list.dataset.reorder, order: order(list) });
    list.setAttribute("aria-busy", "true");
    try {
      const res = await fetch("/my-top-5/order", { method: "POST", body, headers: { Accept: "application/json" } });
      if (res.status === 409) return location.reload(); // changed elsewhere: show what's saved
      if (!res.ok) throw new Error(String(res.status));
      status.textContent = "Order saved.";
    } catch {
      status.textContent = "Couldn't save the order. Reload the page and try again.";
      alert(status.textContent);
    } finally {
      list.removeAttribute("aria-busy");
    }
  }

  for (const list of lists) {
    list.classList.add("sortable");
    list.querySelectorAll(".drag-handle").forEach((h) => (h.hidden = false));

    // ↑ and ↓: move the row here and save, keeping focus on the button.
    list.addEventListener("click", (event) => {
      const button = event.target.closest("[data-move]");
      if (!button) return;
      event.preventDefault();
      const li = button.closest("li");
      if (button.dataset.move === "up" && li.previousElementSibling) li.previousElementSibling.before(li);
      else if (button.dataset.move === "down" && li.nextElementSibling) li.nextElementSibling.after(li);
      else return;
      refresh(list);
      const same = li.querySelector(`[data-move="${button.dataset.move}"]`);
      (same.disabled ? li.querySelector("[data-move]:not([disabled])") : same)?.focus();
      save(list);
    });

    // Dragging: the row follows the pointer, and the others make room.
    let drag = null;

    list.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest(".drag-handle");
      if (!handle || event.button !== 0) return;
      event.preventDefault();
      const li = handle.closest("li");
      handle.setPointerCapture(event.pointerId);
      drag = { li, handle, before: order(list), startY: event.clientY, top: li.getBoundingClientRect().top };
      li.classList.add("dragging");
    });

    list.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const { li } = drag;
      // Swap with a neighbour once the pointer passes its middle. The
      // neighbour is what moves: moving the dragged row would end the drag.
      const prev = li.previousElementSibling;
      const next = li.nextElementSibling;
      if (prev && event.clientY < prev.getBoundingClientRect().top + prev.offsetHeight / 2) li.after(prev);
      else if (next && event.clientY > next.getBoundingClientRect().top + next.offsetHeight / 2) li.before(next);
      // Keep the row under the pointer between swaps.
      li.style.transform = "";
      const shift = event.clientY - drag.startY - (li.getBoundingClientRect().top - drag.top);
      li.style.transform = `translateY(${shift}px)`;
    });

    function drop() {
      if (!drag) return;
      const { li, before } = drag;
      drag = null;
      li.classList.remove("dragging");
      li.style.transform = "";
      refresh(list);
      if (order(list) !== before) save(list);
    }
    list.addEventListener("pointerup", drop);
    list.addEventListener("pointercancel", drop);
    list.addEventListener("lostpointercapture", drop);
  }
})();
