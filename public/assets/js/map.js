// Location maps, using Leaflet (served from /assets/vendor) and
// OpenStreetMap tiles.
//
// - Item pages: a small map with a pin, for each .map[data-lat][data-lon].
// - Item form: each [data-location] block gets a "Find on map" button that
//   asks the site's /api/geocode, lists matches, and shows a draggable pin.
//   The pin's position goes into the hidden lat/lon fields.
//
// Without JavaScript none of this runs: item pages show the address and a
// link, and the form sends the address alone (the site looks it up on save).

(function () {
  if (typeof L === "undefined") return;

  const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  function makeMap(el, lat, lon, { interactive = true } = {}) {
    el.hidden = false;
    const map = L.map(el, {
      scrollWheelZoom: false, // don't hijack page scrolling
      dragging: interactive || !L.Browser.mobile,
      tap: false,
    }).setView([lat, lon], 16);
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: ATTRIBUTION,
      // The site sends no referrer by default; OpenStreetMap's tile policy
      // asks for one.
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(map);
    return map;
  }

  // ---- Item pages -----------------------------------------------------------

  document.querySelectorAll(".map[data-lat][data-lon]").forEach((el) => {
    const lat = Number(el.dataset.lat);
    const lon = Number(el.dataset.lon);
    const map = makeMap(el, lat, lon, { interactive: false });
    L.marker([lat, lon], { keyboard: false }).addTo(map);
  });

  // ---- Item form ------------------------------------------------------------

  document.querySelectorAll("[data-location]").forEach((block) => {
    const address = block.querySelector("[data-address]");
    const latField = block.querySelector("[data-lat]");
    const lonField = block.querySelector("[data-lon]");
    const findButton = block.querySelector("[data-find]");
    const status = block.querySelector("[data-status]");
    const results = block.querySelector("[data-results]");
    const mapEl = block.querySelector("[data-map]");
    const pinHelp = block.querySelector("[data-pin-help]");
    let map = null;
    let marker = null;

    findButton.hidden = false;

    function setPoint(lat, lon) {
      latField.value = lat.toFixed(6);
      lonField.value = lon.toFixed(6);
    }

    function showPin(lat, lon) {
      if (!map) {
        map = makeMap(mapEl, lat, lon);
        marker = L.marker([lat, lon], { draggable: true, autoPan: true, title: "Drag to the exact spot" }).addTo(map);
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          setPoint(p.lat, p.lng);
        });
      } else {
        marker.setLatLng([lat, lon]);
        map.setView([lat, lon], 16);
      }
      pinHelp.hidden = false;
      // The map may have been sized while hidden.
      setTimeout(() => map.invalidateSize(), 0);
    }

    function clearPin() {
      latField.value = "";
      lonField.value = "";
      if (map) {
        map.remove();
        map = null;
        marker = null;
      }
      mapEl.hidden = true;
      pinHelp.hidden = true;
    }

    function choose(place) {
      address.value = place.label.length <= 300 ? place.label : address.value;
      setPoint(place.lat, place.lon);
      results.hidden = true;
      results.replaceChildren();
      status.textContent = [place.town, place.area, place.country].filter(Boolean).join(", ");
      showPin(place.lat, place.lon);
    }

    async function find() {
      const q = address.value.trim();
      if (q.length < 3) {
        status.textContent = "Type the address first.";
        return;
      }
      status.textContent = "Looking it up…";
      findButton.disabled = true;
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { headers: { Accept: "application/json" } });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Lookup failed");
        results.replaceChildren();
        if (!body.results.length) {
          status.textContent = "No match found. Check the address, or save it as it is.";
          return;
        }
        if (body.results.length === 1) return choose(body.results[0]);
        status.textContent = "Which one?";
        for (const place of body.results) {
          const li = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "link";
          button.textContent = place.label;
          button.addEventListener("click", () => choose(place));
          li.append(button);
          results.append(li);
        }
        results.hidden = false;
      } catch (err) {
        status.textContent = err.message || "The address search isn't answering. You can still save the address.";
      } finally {
        findButton.disabled = false;
      }
    }

    findButton.addEventListener("click", find);

    // A changed address no longer matches the pin: drop it, so the site
    // looks the new address up when saving (or "Find on map" sets a new one).
    address.addEventListener("input", () => {
      if (latField.value) {
        clearPin();
        status.textContent = "";
      }
    });

    // Editing an item that already has a point: show it straight away.
    if (latField.value && lonField.value) showPin(Number(latField.value), Number(lonField.value));
  });
})();
