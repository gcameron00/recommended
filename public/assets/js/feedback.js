// Feedback form: adds the window size, to help find layout problems.
document.addEventListener("DOMContentLoaded", () => {
  const field = document.querySelector("[data-viewport]");
  if (field) field.value = `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`;
});
