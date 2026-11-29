// Shows which environment served the page (production or preview).
fetch("/api/health")
  .then((r) => r.json())
  .then((d) => { document.getElementById("env").textContent = d.environment; })
  .catch(() => { document.getElementById("env").textContent = "unavailable"; });
