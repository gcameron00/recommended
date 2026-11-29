// On a Preview (or anything not production), show which environment served
// the page. Production shows nothing.
fetch("/api/health")
  .then((r) => r.json())
  .then((d) => {
    if (d.environment === "production") return;
    document.getElementById("env").textContent = d.environment;
    document.getElementById("env-line").hidden = false;
  })
  .catch(() => {});
