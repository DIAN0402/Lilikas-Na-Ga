/* Hazard map & evacuation centers: hazard layers on the map, live center numbers, edits, add and remove. */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("centers.html");
if (!staff) return;

const STATUS = { open: ["Open", "green", "#1e9e5a"], full: ["Full", "red", "#d32f2f"], closed: ["Closed", "", "#59627a"], unavailable: ["Unavailable", "amber", "#f2a33a"] };
const LAYERS = [["flood", "Flood", "water"], ["landslide", "Landslide", "mountain"], ["faults", "Fault lines", "quake"], ["boundary", "City boundary", "layers"]];
const on = { flood: true, landslide: false, faults: false, boundary: true };
let centers = [], map, layers = {}, pins = {}, dotRenderer;
const dots = () => dotRenderer || (dotRenderer = L.canvas({ padding: .5 }));   // one canvas for all fault dots (fast)

$("#actions").innerHTML = `<button class="btn primary" id="addbtn">${icon("plus")}Add center</button>`;
$("#addbtn").onclick = () => { $("#addcard").hidden = false; $("#n-name").focus(); $("#addcard").scrollIntoView({ behavior: "smooth" }); };

// ---------------------------------------------------------------- map
function initMap() {
  const c = A.CFG.CITY || { lat: 13.7565, lon: 121.0583 };
  map = L.map("map", { scrollWheelZoom: false }).setView([c.lat, c.lon], 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  map.on("click", async e => {
    if ($("#addcard").hidden) return;
    try {                                  // Batangas City only: points outside the boundary are not accepted
      const a = await A.api(`/api/assess?lat=${e.latlng.lat}&lon=${e.latlng.lng}&hazards=flood`);
      if (a.inside_city === false) return A.toast("This point is outside Batangas City and is not covered. Choose a location inside the city boundary.");
    } catch { return A.toast("Could not verify this point is inside Batangas City. Check your connection and try again."); }
    $("#n-lat").value = e.latlng.lat.toFixed(5); $("#n-lon").value = e.latlng.lng.toFixed(5); A.toast("Location set from the map");
  });
  drawLayerChips();
  LAYERS.forEach(([k]) => { if (on[k]) toggleLayer(k, true); });
}
function drawLayerChips() {
  $("#layers").innerHTML = LAYERS.map(([k, l, ic]) => `<button class="chip ${on[k] ? "on" : ""}" data-l="${k}">${icon(on[k] ? "check" : ic)}${l}</button>`).join("");
  $$("#layers [data-l]").forEach(b => b.onclick = () => { on[b.dataset.l] = !on[b.dataset.l]; toggleLayer(b.dataset.l, on[b.dataset.l]); drawLayerChips(); });
}
const FLOOD = ["#9ec5ea", "#4f8fd0", "#1f5aa6"], SLIDE = ["#f0cf8a", "#d79b3b", "#a8631a"];
async function toggleLayer(name, show) {
  try {
    if (!layers[name]) {
      const d = await fetch(A.apiUrl(`/layers/${name}.json`)).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
      const shade = (c, cols) => ({ color: cols[c - 1], fillColor: cols[c - 1], fillOpacity: .28 + c * .1, weight: 0 });
      layers[name] = name === "flood" ? L.geoJSON(d, { style: ft => shade(ft.properties.c, FLOOD), interactive: false })
        : name === "landslide" ? L.geoJSON(d, { style: ft => shade(ft.properties.c, SLIDE), interactive: false })
        : name === "boundary" ? L.geoJSON(d, { style: { color: "#5f7083", weight: 1.5, fill: false, dashArray: "4 4" }, interactive: false })
        : faultDots(d, map, { renderer: dots() });      // fault lines: traced points, thinned (see faultDots)
    }
    if (show) layers[name].addTo(map); else map.removeLayer(layers[name]);
    Object.values(pins).forEach(p => p.bringToFront && p.bringToFront());
  } catch { A.toast("Could not load the " + name + " layer."); }
}
// Fault lines are traced from a PHIVOLCS map image: thousands of points a few pixels wide, not real lines.
// Keep one point per ~90 m cell (removes the thickness) and size the dots by zoom, so they read as thin lines.
function faultDots(d, map, opts) {
  const seen = new Set(), pts = [];
  d.features.forEach(f => (f.geometry.type === "MultiPoint" ? f.geometry.coordinates : []).forEach(([x, y]) => {
    const k = Math.round(x / 0.0008) + ":" + Math.round(y / 0.0008);
    if (!seen.has(k)) { seen.add(k); pts.push([y, x]); }
  }));
  const size = () => { const z = map.getZoom(); return z <= 11 ? 0.6 : z === 12 ? 0.8 : z === 13 ? 1.1 : 1.5; };
  const g = L.layerGroup(pts.map(ll => L.circleMarker(ll, { ...opts, radius: size(), color: "#c62828", weight: 0, fillOpacity: .8, interactive: false })));
  map.on("zoomend", () => { const r = size(); g.eachLayer(m => m.setRadius(r)); });
  return g;
}
function drawPins() {
  const ids = new Set(centers.map(c => c.id));
  Object.keys(pins).forEach(id => { if (!ids.has(id)) { map.removeLayer(pins[id]); delete pins[id]; } });
  centers.forEach(c => {
    const col = (STATUS[c.status] || STATUS.closed)[2];
    const html = `<div class="pin" style="background:${col}">${icon("home")}</div>`;
    const tip = `${esc(c.name)} · ${(STATUS[c.status] || [c.status])[0]} · ${c.occupied} of ${c.capacity}`;
    if (!pins[c.id]) {
      pins[c.id] = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html, iconSize: [26, 26], iconAnchor: [13, 13] }) })
        .addTo(map).bindTooltip(tip, { direction: "top", offset: [0, -14], className: "tag" });
      pins[c.id].on("click", () => { const row = document.querySelector(`tr[data-id="${c.id}"]`); if (row) { row.scrollIntoView({ behavior: "smooth", block: "center" }); row.querySelector(".o").focus(); } });
    } else { pins[c.id].setIcon(L.divIcon({ className: "", html, iconSize: [26, 26], iconAnchor: [13, 13] })); pins[c.id].setTooltipContent(tip); }
  });
}

// ---------------------------------------------------------------- centers table
async function load(keepInputs) {
  try { centers = await A.api("/api/centers"); }
  catch (e) { $("#ctable").innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  drawPins();
  const open = centers.filter(c => c.status === "open").length;
  $("#opencount").innerHTML = pill(`${open} of ${centers.length} open`, open ? "green" : "", true);
  if (keepInputs && document.querySelector("#ctable tr.dirty")) return updateNumbers();
  $("#ctable").innerHTML = centers.length ? `<table class="table"><thead><tr><th>Center</th><th>Status</th><th>People checked in</th>
      <th>Capacity</th><th>Updated</th><th></th></tr></thead><tbody>${centers.map(row).join("")}</tbody></table>`
    : `<p class="empty">No evacuation centers yet. Add one below.</p>`;
  $$("#ctable tr[data-id]").forEach(wire);
}
function row(c) {
  const [, kind] = STATUS[c.status] || ["", ""];
  return `<tr data-id="${esc(c.id)}">
    <td><span class="stack"><b>${esc(c.name)}</b><small>${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}${c.contact ? " · " + esc(c.contact) : ""}${c.sample ? " · sample" : ""}</small></span></td>
    <td><select class="input sm st">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${k === c.status ? "selected" : ""}>${l}</option>`).join("")}</select></td>
    <td><div class="occ"><button class="btn q" data-d="-10">−10</button><button class="btn q" data-d="-1">−1</button>
      <input class="input sm o" type="number" min="0" value="${c.occupied}" aria-label="People checked in"><button class="btn q" data-d="1">+1</button><button class="btn q" data-d="10">+10</button></div>
      <div class="bar ${kind === "red" ? "" : kind === "amber" ? "amber" : "green"}" style="width:220px;margin-top:8px"><i style="width:${A.pct(c.occupied, c.capacity)}%"></i></div></td>
    <td><input class="input sm cap" type="number" min="1" value="${c.capacity}" style="width:86px" aria-label="Capacity"></td>
    <td class="time">${esc(c.updated || "Not yet")}</td>
    <td><div class="actions" style="flex-wrap:nowrap"><button class="btn sm primary save">Save</button><button class="btn sm quiet del" title="Remove center">${icon("trash")}</button></div></td></tr>`;
}
function wire(tr) {
  const id = tr.dataset.id, dirty = () => tr.classList.add("dirty");
  $$("[data-d]", tr).forEach(b => b.onclick = () => { const o = $(".o", tr); o.value = Math.max(0, (+o.value || 0) + +b.dataset.d); save(tr); });
  $$("input, select", tr).forEach(i => i.addEventListener("input", dirty));
  $(".save", tr).onclick = () => save(tr);
  $(".del", tr).onclick = async () => {
    if (!A.confirmTwice($(".del", tr), "Remove?")) return;
    try { await A.api("/api/centers/" + encodeURIComponent(id), { method: "DELETE" }); A.toast("Center removed"); load(); } catch (e) { A.toast(e.message); }
  };
}
function updateNumbers() {
  centers.forEach(c => {
    const tr = document.querySelector(`#ctable tr[data-id="${c.id}"]`);
    if (!tr || tr.classList.contains("dirty")) return;
    $(".o", tr).value = c.occupied; $(".st", tr).value = c.status; $(".bar i", tr).style.width = A.pct(c.occupied, c.capacity) + "%";
    tr.querySelector(".time").textContent = c.updated || "Not yet";
  });
}
async function save(tr) {
  const body = { occupied: +$(".o", tr).value, capacity: +$(".cap", tr).value, status: $(".st", tr).value, manual: true };   // numbers are always set by staff
  try {
    await A.api("/api/centers/" + encodeURIComponent(tr.dataset.id), { method: "POST", body });
    tr.classList.remove("dirty"); A.toast("Saved. Residents see the new numbers now."); load();
  } catch (e) { A.toast(e.message); }
}

// ---------------------------------------------------------------- add form
$("#add").onclick = async () => {
  const body = { name: $("#n-name").value, lat: $("#n-lat").value, lon: $("#n-lon").value, capacity: $("#n-cap").value, status: $("#n-status").value,
    contact: $("#n-contact").value, facilities: $$(".fac:checked").map(i => i.value) };
  try {
    const d = await A.api("/api/admin/centers", { method: "POST", body });
    ["#n-name", "#n-lat", "#n-lon", "#n-cap", "#n-contact"].forEach(s => $(s).value = ""); $$(".fac").forEach(i => i.checked = false);
    $("#addmsg").className = "msg ok"; $("#addmsg").textContent = `Added ${d.name}.`; load();
  } catch (e) { $("#addmsg").className = "msg err"; $("#addmsg").textContent = e.message; }
};
$("#addclose").onclick = () => { $("#addcard").hidden = true; };

initMap();
await load();
setInterval(() => load(true), 10000);
})();
