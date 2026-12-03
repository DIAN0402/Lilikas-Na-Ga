/* App frame shared by every in-app screen: dark sidebar, top bar (location, language, alerts, account),
   mobile top bar + tab bar, and the floating "Hey Lilikas" button. A page only provides <main id="page" data-nav="...">. */
(() => {
"use strict";
const { $, $$, esc, icon, t } = LNG;
const page = $("#page");
const navKey = page.dataset.nav || "overview";

const NAV = [
  ["overview", "overview.html", "grid", "Overview"],
  ["map", "map.html", "map", "Hazard map & evacuation"],
  ["alerts", "alerts.html", "bell", "Alerts"],
  ["prep", "preparedness.html", "shield", "Preparedness & help"],
];

function sidebar() {
  return `<aside class="side" aria-label="Main">
    <a class="logo" href="index.html" aria-label="Lilikas na ga? home">${LNG.brandHtml("stacked")}</a>
    <nav>${NAV.map(([k, href, ic, label]) => `<a href="${href}" class="${k === navKey ? "on" : ""}" ${k === navKey ? 'aria-current="page"' : ""}>${icon(ic)}<span data-i18n>${label}</span>${k === "alerts" ? '<span class="dot" id="nav-alert-dot" hidden></span>' : ""}</a>`).join("")}</nav>
    <div class="city">${icon("pin")} Batangas City</div>
    <div class="help"><b>${icon("phone")}<span data-i18n>Need urgent help?</span></b><span data-i18n>For emergencies, call 911.</span>
      <a class="btn primary" href="preparedness.html#contacts" data-i18n>Emergency contacts</a></div>
  </aside>`;
}

function topbar() {
  const u = LNG.user(), l = LNG.loc();
  return `<header class="topbar">
    <div style="position:relative">
      <button class="loc-btn" id="loc-btn" aria-haspopup="dialog" aria-expanded="false">${icon("pin")}<span id="loc-label">${esc(l.label)}</span>${icon("down")}</button>
      <div class="locpop" id="locpop" role="dialog" aria-label="Choose your area">
        <form id="loc-form" autocomplete="off"><input class="input" id="loc-q" placeholder="Search your barangay, e.g. Alangilan" aria-label="Search your barangay" role="combobox" aria-autocomplete="list" aria-controls="loc-sugs" aria-expanded="false"><button class="btn primary">${icon("arrowR")}<span class="sr-only">Search</span></button></form>
        <div class="loc-sugs" id="loc-sugs" role="listbox" hidden></div>
        <p class="hint">Type your barangay and pick it from the list, or pin your spot on the map. Saved on this device only.</p>
        <div class="opts">
          <button type="button" data-locate>${icon("locate")} Use my device location</button>
          <button type="button" data-pickmap>${icon("map")} Pick my spot on the map</button>
          <button type="button" data-default>${icon("home")} Batangas City centre</button>
        </div>
        <p class="error" id="loc-err" hidden></p>
      </div>
    </div>
    <span class="grow"></span>
    <button class="link use-loc" data-locate>${icon("locate")}<span data-i18n>Use my location</span></button>
    <div class="lang" role="group" aria-label="Language"><button data-lang="en">EN</button>/<button data-lang="fil">Filipino</button></div>
    <div class="bellwrap">
      <button class="iconbtn" id="bell-btn" aria-label="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="notifpop">${icon("bell")}<span class="ping" id="bell-ping" hidden></span></button>
      <div class="notifpop" id="notifpop" role="region" aria-label="Notifications">
        <div class="np-head"><b data-i18n>Notifications</b><a href="alerts.html" data-i18n>See all alerts</a></div>
        <div class="np-list" id="np-list"><p class="np-empty">Loading…</p></div>
      </div>
    </div>
    <div class="who">${u
      ? `<button id="who-btn" aria-haspopup="menu" aria-expanded="false"><span class="avatar">${esc(u.initials)}</span><span class="who-name">${esc(u.first_name)} ${esc((u.name.split(" ")[1] || "")[0] || "")}${u.name.split(" ")[1] ? "." : ""}</span>${icon("down")}</button>
         <div class="menu" id="who-menu" role="menu"><a href="alert-preferences.html" role="menuitem">${icon("sliders")} Alert preferences</a><button data-logout role="menuitem">${icon("logout")} <span data-i18n>Log out</span></button></div>`
      : `<a class="btn sm" href="login.html?next=${encodeURIComponent(location.pathname.split("/").pop() + location.search)}" data-i18n>Log in</a>`}</div>
  </header>`;
}

function mobileTop() {
  return `<div class="mtop"><a href="index.html">${LNG.brandHtml("horizontal")}</a>
    <select aria-label="Language" id="m-lang"><option value="en">EN</option><option value="fil">FIL</option></select></div>`;
}
function tabbar() {
  const tab = (k, href, ic, label) => `<a href="${href}" class="${k === navKey ? "on" : ""}">${icon(ic)}<span data-i18n>${label}</span></a>`;
  return `<nav class="tabbar" aria-label="Main">${tab("overview", "overview.html", "grid", "Overview")}${tab("map", "map.html", "map", "Map")}
    <button class="mid" data-assist-open><span class="ib">${icon("mic")}</span><span data-i18n>Assist</span></button>
    ${tab("alerts", "alerts.html", "bell", "Alerts")}${tab("prep", "preparedness.html", "shield", "Help")}</nav>`;
}
function hey() {
  return `<button class="hey" data-assist-open aria-label="Open Lilikas Assist"><span class="mic">${icon("mic")}</span><span><b data-i18n>Hey Lilikas</b><small data-i18n>Say it or tap to report</small></span></button>`;
}

// ---------------------------------------------------------------- build
const shell = document.createElement("div");
shell.className = "shell";
shell.innerHTML = sidebar() + `<div class="main">${mobileTop()}${topbar()}</div>`;
page.replaceWith(shell);
$(".main", shell).appendChild(page);
$(".main", shell).insertAdjacentHTML("beforeend", `<footer class="foot"><a href="methodology.html" data-i18n>Data & methodology</a> · <a href="methodology.html#privacy" data-i18n>Privacy</a></footer>`);
document.body.insertAdjacentHTML("beforeend", tabbar() + hey());
document.body.classList.add("app");

// ---------------------------------------------------------------- behaviour
function syncLang() {
  $$("[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === LNG.lang())));
  const m = $("#m-lang"); if (m) m.value = LNG.lang();
  LNG.applyI18n();
}
$$("[data-lang]").forEach(b => b.onclick = () => { LNG.setLang(b.dataset.lang); syncLang(); });
$("#m-lang").onchange = e => { LNG.setLang(e.target.value); syncLang(); };
syncLang();

const pop = $("#locpop"), locBtn = $("#loc-btn");
function togglePop(open) { pop.classList.toggle("open", open); locBtn.setAttribute("aria-expanded", String(open)); if (open) setTimeout(() => $("#loc-q").focus(), 30); }
locBtn.onclick = e => { e.stopPropagation(); togglePop(!pop.classList.contains("open")); };
pop.onclick = e => e.stopPropagation();
document.addEventListener("click", () => { togglePop(false); const m = $("#who-menu"); if (m) m.classList.remove("open"); });
const err = msg => { const el = $("#loc-err"); el.hidden = !msg; el.textContent = msg || ""; };
// ---- barangay search: the 105 barangays of Batangas City (PSA list), matched as you type
const BARANGAYS = ["Alangilan", "Balagtas", "Balete", "Banaba Center", "Banaba Ibaba", "Banaba Kanluran", "Banaba Silangan", "Barangay 1", "Barangay 2", "Barangay 3", "Barangay 4", "Barangay 5", "Barangay 6", "Barangay 7", "Barangay 8", "Barangay 9", "Barangay 10", "Barangay 11", "Barangay 12", "Barangay 13", "Barangay 14", "Barangay 15", "Barangay 16", "Barangay 17", "Barangay 18", "Barangay 19", "Barangay 20", "Barangay 21", "Barangay 22", "Barangay 23", "Barangay 24", "Bilogo", "Bolbok", "Bukal", "Calicanto", "Catandala", "Concepcion", "Conde Itaas", "Conde Labac", "Cuta", "Dalig", "Dela Paz", "Dela Paz Pulot Aplaya", "Dela Paz Pulot Itaas", "Domoclay", "Dumantay", "Gulod Itaas", "Gulod Labak", "Haligue Kanluran", "Haligue Silangan", "Ilihan", "Kumba", "Kumintang Ibaba", "Kumintang Ilaya", "Libjo", "Liponpon Isla Verde", "Maapas", "Mabacong", "Mahabang Dahilig", "Mahabang Parang", "Mahacot Kanluran", "Mahacot Silangan", "Malalim", "Malibayo", "Malitam", "Maruclap", "Pagkilatan", "Paharang Kanluran", "Paharang Silangan", "Pallocan Kanluran", "Pallocan Silangan", "Pinamucan", "Pinamucan Ibaba", "Pinamucan Silangan", "Sampaga", "San Agapito Isla Verde", "San Agustin Kanluran Isla Verde", "San Agustin Silangan Isla Verde", "San Andres Isla Verde", "San Antonio Isla Verde", "San Isidro", "San Jose Sico", "San Miguel", "San Pedro", "Santa Clara", "Santa Rita Aplaya", "Santa Rita Karsada", "Santo Domingo", "Santo Niño", "Simlong", "Sirang Lupa", "Sorosoro Ibaba", "Sorosoro Ilaya", "Sorosoro Karsada", "Tabangao Ambulong", "Tabangao Aplaya", "Tabangao Dao", "Talahib Pandayan", "Talahib Payapa", "Talumpok Kanluran", "Talumpok Silangan", "Tinga Itaas", "Tinga Labak", "Tulo", "Wawa"];
const fold = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(brgy|bgy|barangay)\.?\s*/g, "barangay ").replace(/\s+/g, " ").trim();
function matchBarangays(q) {
  const f = fold(q); if (!f) return [];
  const num = f.match(/^(?:barangay )?(\d{1,2})$/);
  if (num) return BARANGAYS.filter(b => b === `Barangay ${+num[1]}`);
  const words = f.replace(/^barangay /, "").split(" ");
  const score = b => { const n = fold(b); if (n === f) return 0; if (n.startsWith(f)) return 1; if (words.every(w => n.split(" ").some(x => x.startsWith(w)))) return 2; if (n.includes(f)) return 3; return 9; };
  return BARANGAYS.map(b => [score(b), b]).filter(x => x[0] < 9).sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1])).slice(0, 7).map(x => x[1]);
}
// OpenStreetMap sometimes uses English names ("Pallocan West"): turn them into the official ones ("Pallocan Kanluran")
function officialBarangay(name) {
  const t = String(name).replace(/^(brgy\.?|barangay)\s+(?=\D)/i, "").replace(/\bWest\b/i, "Kanluran").replace(/\bEast\b/i, "Silangan")
    .replace(/\bProper\b/i, "").replace(/\bSta\.?\s/i, "Santa ").replace(/\bSto\.?\s/i, "Santo ").trim();
  return BARANGAYS.find(b => fold(b) === fold(t)) || matchBarangays(t).find(b => fold(b).startsWith(fold(t))) || t;
}
LNG.officialBarangay = officialBarangay;
const brgyLabel = b => (/^Barangay \d/.test(b) ? b : `Brgy. ${b}`) + ", Batangas City";
let sugIdx = -1;
function showSugs() {
  const box = $("#loc-sugs"), q = $("#loc-q").value, list = matchBarangays(q);
  sugIdx = -1;
  box.hidden = !q.trim();
  $("#loc-q").setAttribute("aria-expanded", String(!box.hidden));
  box.innerHTML = list.length ? list.map((b, i) => `<button type="button" role="option" data-brgy="${esc(b)}" id="sug-${i}">${icon("pin")}<span>${esc(b)}</span></button>`).join("")
    : `<p class="none">No barangay with that name. Press Enter to search it as a place, or pin it on the map.</p>`;
  $$("[data-brgy]", box).forEach(b => b.onclick = () => chooseBarangay(b.dataset.brgy));
}
async function chooseBarangay(b) {
  err(""); $("#loc-q").value = b; $("#loc-sugs").hidden = true;
  try {
    const d = await LNG.locate(`${b}, Batangas City, Batangas`);
    LNG.setLoc({ lat: d.lat, lon: d.lon, label: brgyLabel(b), source: "manual" }); togglePop(false); $("#loc-q").value = "";
    LNG.toast(`Location set to ${brgyLabel(b)}.`);
  } catch { err("We could not find that barangay on the map. Pin your spot on the map instead."); }
}
$("#loc-q").oninput = showSugs;
$("#loc-q").onkeydown = e => {
  const opts = $$("[data-brgy]", $("#loc-sugs")); if (!opts.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
  e.preventDefault(); sugIdx = (sugIdx + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length;
  opts.forEach((o, i) => o.classList.toggle("on", i === sugIdx)); $("#loc-q").setAttribute("aria-activedescendant", opts[sugIdx].id);
};
$("#loc-form").onsubmit = async e => {
  e.preventDefault(); const q = $("#loc-q").value.trim(); if (!q) return; err("");
  const opts = $$("[data-brgy]", $("#loc-sugs")), list = matchBarangays(q);
  if (sugIdx >= 0 && opts[sugIdx]) return chooseBarangay(opts[sugIdx].dataset.brgy);
  if (list.length) return chooseBarangay(list[0]);
  try {   // a landmark or street in Batangas City (school, church, mall…)
    const d = await LNG.locate(q);
    if (!await LNG.isWithinCityBoundary(d.lat, d.lon)) return err("This point is outside Batangas City and is not covered. Choose a location inside the city boundary.");   // Batangas City only
    LNG.setLoc({ lat: d.lat, lon: d.lon, label: d.label.split(",").slice(0, 2).join(","), source: "manual" }); togglePop(false); $("#loc-q").value = ""; $("#loc-sugs").hidden = true;
  } catch (ex) { err(ex.status === 404 ? "Place not found. Pick your barangay from the list or pin it on the map." : ex.message); }
};

// ---- pin your spot on a map of Batangas City (Leaflet is loaded only when needed)
let leafletReady = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletReady = leafletReady || new Promise((res, rej) => {
    if (!document.querySelector('link[href*="leaflet.css"]')) document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="assets/vendor/leaflet/leaflet.css">');
    const s = document.createElement("script"); s.src = "assets/vendor/leaflet/leaflet.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
}
async function pickOnMap() {
  togglePop(false);
  document.body.insertAdjacentHTML("beforeend", `<div class="locask" id="pickmap" role="dialog" aria-modal="true" aria-labelledby="pickmap-t">
    <div class="locask-card pickmap-card"><div class="pickmap-head"><h2 id="pickmap-t">Pin your spot</h2><button class="iconbtn" id="pickmap-x" aria-label="Close">${icon("x")}</button></div>
      <p>Tap where you are in Batangas City. You can drag the pin to fix it.</p>
      <div id="pickmap-map" class="pickmap-map"></div>
      <p class="pickmap-place" id="pickmap-place">No spot chosen yet</p>
      <button class="btn primary block" id="pickmap-ok" disabled>${icon("pin")} <span>Use this spot</span></button></div></div>`);
  const box = $("#pickmap"), close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  $("#pickmap-x").onclick = close; box.onclick = e => { if (e.target === box) close(); };
  try { await loadLeaflet(); } catch { $("#pickmap-place").textContent = "The map could not load. Check your internet and try again."; return; }
  const l = LNG.loc(), start = l.at ? [l.lat, l.lon] : [LNG.CFG.DEFAULT_LOCATION.lat, LNG.CFG.DEFAULT_LOCATION.lon];
  const map = L.map("pickmap-map", { zoomControl: true }).setView(start, l.at ? 15 : 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  fetch(LNG.apiUrl("/layers/boundary.json")).then(r => r.json()).then(g => {
    const city = L.geoJSON(g, { style: { color: "#c62828", weight: 2, fill: true, fillOpacity: .04, dashArray: "5 5" }, interactive: false }).addTo(map);
    if (!l.at) map.fitBounds(city.getBounds(), { padding: [10, 10] });
  }).catch(() => {});
  const outsideMessage = "This point is outside Batangas City and is not covered. Choose a location inside the city boundary.";
  let pin = null, picked = null, acceptedPoint = null, seq = 0;
  const place = async ll => {
    const my = ++seq, previousPoint = acceptedPoint;
    $("#pickmap-ok").disabled = true;
    $("#pickmap-place").textContent = "Checking the Batangas City boundary…";
    try {
      if (!await LNG.isWithinCityBoundary(ll.lat, ll.lng)) {
        if (my !== seq) return;
        if (pin && previousPoint) pin.setLatLng(previousPoint);
        else if (pin) { map.removeLayer(pin); pin = null; }
        $("#pickmap-place").textContent = picked
          ? `${outsideMessage} Your previous in-city point remains selected.`
          : outsideMessage;
        $("#pickmap-ok").disabled = !picked;
        LNG.toast(outsideMessage);
        return;
      }
    } catch {
      if (my !== seq) return;
      if (pin && previousPoint) pin.setLatLng(previousPoint);
      else if (pin) { map.removeLayer(pin); pin = null; }
      const message = "Could not verify this point is inside Batangas City. Check your connection and try again.";
      $("#pickmap-place").textContent = picked ? `${message} Your previous in-city point remains selected.` : message;
      $("#pickmap-ok").disabled = !picked;
      LNG.toast(message);
      return;
    }
    if (my !== seq) return;
    let label = "Pinned spot, Batangas City";
    try {
      const c = await LNG.api(`/api/assist/context?lat=${ll.lat}&lon=${ll.lng}`);
      if (my !== seq) return;
      if (c.barangay) label = brgyLabel(officialBarangay(c.barangay));
    } catch { /* Keep the generic label after the boundary has been verified. */ }
    if (my !== seq) return;
    picked = { lat: ll.lat, lon: ll.lng, label };
    acceptedPoint = L.latLng(ll.lat, ll.lng);
    if (!pin) {
      pin = L.marker(acceptedPoint, { draggable: true }).addTo(map);
      pin.on("dragend", () => place(pin.getLatLng()));
    } else pin.setLatLng(acceptedPoint);
    $("#pickmap-place").innerHTML = `${icon("pin")} ${esc(picked.label)}`;
    $("#pickmap-ok").disabled = false;
  };
  map.on("click", e => place(e.latlng));
  setTimeout(() => map.invalidateSize(), 60);
  $("#pickmap-ok").onclick = () => { if (!picked) return; LNG.setLoc({ ...picked, source: "manual" }); close(); LNG.toast(`Location set to ${picked.label}.`); };
}
$("[data-pickmap]", pop).onclick = e => { e.stopPropagation(); pickOnMap(); };
$("[data-default]", pop).onclick = () => { LNG.setLoc(LNG.CFG.DEFAULT_LOCATION); togglePop(false); };

// "Use my location" goes through the consent screen the first time (Figma: Location access consent · Desktop)
async function useDevice() {
  if (!LNG.store.get("locConsent", false)) { location.href = "location.html?next=" + encodeURIComponent(location.pathname.split("/").pop()); return; }
  try {
    const p = await LNG.deviceLocation();
    let label = "Your device location";
    try { const c = await LNG.api(`/api/assist/context?lat=${p.lat}&lon=${p.lon}`); if (c.barangay) label = `Brgy. ${c.barangay}, Batangas City`; } catch { /* keep generic */ }
    LNG.setLoc({ lat: p.lat, lon: p.lon, label, source: "device" }); togglePop(false); LNG.toast("Location updated.");
  } catch (ex) { err(ex.message); LNG.toast(ex.message); }
}
$$("[data-locate]").forEach(b => b.onclick = e => { e.stopPropagation(); useDevice(); });
LNG.on("location", l => { $("#loc-label").textContent = l.label; });

// ---------------------------------------------------------------- location popup
// Opens by itself when someone has not shared their device location yet. "Not now" hides it until the next visit
// (browser session); choosing a barangay by hand or sharing the device location stops it for good on this device.
function locationAsk() {
  const page = location.pathname.split("/").pop();
  if (/^(location|login|signup|share)\.html$/.test(page)) return;
  const l = LNG.loc();
  if (l.source === "device" || (l.source === "manual" && l.at)) return;
  try { if (sessionStorage.getItem("locAskSkip")) return; } catch { /* private mode */ }
  document.body.insertAdjacentHTML("beforeend", `<div class="locask" id="locask" role="dialog" aria-modal="true" aria-labelledby="locask-t">
    <div class="locask-card">
      <span class="ib">${icon("locate")}</span>
      <h2 id="locask-t" data-i18n>Share your location?</h2>
      <p>Lilikas uses it to show the risk where you are, your barangay and the nearest evacuation center.</p>
      <ul>
        <li>${icon("lock")}<span>It stays on this device. Nothing is sent to family or responders unless you choose to.</span></li>
        <li>${icon("pin")}<span>Not continuous tracking: it is read once, when you allow it.</span></li>
      </ul>
      <p class="error" id="locask-err" hidden></p>
      <button class="btn primary block" id="locask-use">${icon("locate")} <span>Use my location</span></button>
      <button class="btn block" id="locask-manual">${icon("map")} <span>Choose my barangay instead</span></button>
      <button class="link" id="locask-skip">Not now</button>
      <p class="fine">Your browser will ask for permission next. You can change it anytime in browser settings.</p>
    </div></div>`);
  const box = $("#locask"), close = () => { box.remove(); document.removeEventListener("keydown", esc); };
  const esc = e => { if (e.key === "Escape") skip(); };
  const skip = () => { try { sessionStorage.setItem("locAskSkip", "1"); } catch { /* ignore */ } close(); };
  document.addEventListener("keydown", esc);
  box.onclick = e => { if (e.target === box) skip(); };
  $("#locask-skip").onclick = skip;
  $("#locask-manual").onclick = e => { e.stopPropagation(); close(); window.scrollTo(0, 0); togglePop(true); };
  $("#locask-use").onclick = async () => {
    const b = $("#locask-use"), msg = $("#locask-err"); msg.hidden = true; b.disabled = true; b.lastElementChild.textContent = "Waiting for your browser…";
    LNG.store.set("locConsent", true);
    try {
      const p = await LNG.deviceLocation();
      let label = "Your device location";
      try { const c = await LNG.api(`/api/assist/context?lat=${p.lat}&lon=${p.lon}`); if (c.barangay) label = `Brgy. ${c.barangay}, Batangas City`; } catch { /* keep generic */ }
      LNG.setLoc({ lat: p.lat, lon: p.lon, label, source: "device" }); close(); LNG.toast("Location updated.");
    } catch (ex) {
      msg.textContent = /denied|permission/i.test(ex.message) ? "Location is blocked in your browser. Choose your barangay instead, or allow location in your browser settings." : ex.message;
      msg.hidden = false; b.disabled = false; b.lastElementChild.textContent = "Try again";
    }
  };
  LNG.applyI18n && LNG.applyI18n();
  setTimeout(() => $("#locask-use") && $("#locask-use").focus(), 50);
}
setTimeout(locationAsk, 600);

const who = $("#who-btn");
if (who) who.onclick = e => { e.stopPropagation(); const m = $("#who-menu"); m.classList.toggle("open"); who.setAttribute("aria-expanded", String(m.classList.contains("open"))); };
const lo = $("[data-logout]");
if (lo) lo.onclick = async () => { await LNG.logout(); location.href = "index.html"; };

// ---------------------------------------------------------------- notifications (bell)
// The bell shows a red dot when there is an active alert near you that you have not seen yet. Opening the bell
// marks them as seen (the dot goes away until a new alert arrives). Each notification opens it on the Alerts page.
const SEEN_KEY = "seenAlerts";
let bellAlerts = [], newIds = new Set();
const agoText = t => {
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000);
  if (!isFinite(m)) return ""; if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hr${h > 1 ? "s" : ""} ago`;
  const d = Math.round(h / 24); return `${d} day${d > 1 ? "s" : ""} ago`;
};
function syncBellDot() {
  const seen = new Set(LNG.store.get(SEEN_KEY, []));
  const unseen = bellAlerts.some(a => !seen.has(a.id));
  $("#bell-ping").hidden = !unseen; const dot = $("#nav-alert-dot"); if (dot) dot.hidden = !unseen;
}
function renderBell() {
  const box = $("#np-list"); if (!box) return;
  if (!bellAlerts.length) { box.innerHTML = `<p class="np-empty">${icon("check")} No alerts for your area right now.</p>`; return; }
  box.innerHTML = bellAlerts.slice(0, 6).map(a => {
    const high = a.level === "high", fil = LNG.lang() === "fil" && a.summary_fil;
    return `<a class="np-item ${high ? "high" : ""} ${newIds.has(a.id) ? "new" : ""}" href="alerts.html#${encodeURIComponent(a.id)}">
      <span class="np-ic">${icon(high ? "alert" : "info")}</span>
      <span class="np-body"><span class="np-top"><span class="np-lvl">${esc(high ? (a.level_label || "High · Prepare") : "Advisory")}</span>${newIds.has(a.id) ? '<span class="np-new">New</span>' : ""}</span>
        <b>${esc(a.title)}</b><small>${esc(fil ? a.summary_fil : (a.summary || a.area || ""))}</small>
        <small class="np-when">${esc(a.source || "")}${a.issued ? " · " + agoText(a.issued) : ""}</small></span></a>`;
  }).join("") + (bellAlerts.length > 6 ? `<a class="np-more" href="alerts.html">+${bellAlerts.length - 6} more alerts</a>` : "");
}
// Staff alerts can be aimed at a few barangays: the bell and notifications only show them to people there.
// When the current place has no barangay name, every alert is shown (safer than hiding a warning).
const brgyKey = s => String(s || "").replace(/,?\s*batangas( city)?\s*$/i, "").replace(/^(brgy\.?|barangay)\s+/i, "").trim().toLowerCase();
function forMyArea(a) {
  const list = (a.barangays || []).map(brgyKey).filter(Boolean), label = (LNG.loc() || {}).label || "";
  const mine = /^(brgy\.?|barangay)\s/i.test(label) ? brgyKey(label) : "";
  return !list.length || !mine || list.includes(mine);
}
function loadBell() {
  return LNG.api("/api/feed").then(d => {
    bellAlerts = (d.alerts || []).filter(a => !a.expired && a.near !== false && forMyArea(a))
      .sort((x, y) => (y.level === "high") - (x.level === "high") || new Date(y.issued || 0) - new Date(x.issued || 0));
    syncBellDot();
    if ($("#notifpop").classList.contains("open")) renderBell();
  }).catch(() => { const box = $("#np-list"); if (box && !bellAlerts.length) box.innerHTML = `<p class="np-empty">Alerts could not load. Check your connection.</p>`; });
}
function toggleBell(open) {
  const popEl = $("#notifpop"), btn = $("#bell-btn");
  popEl.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open));
  if (!open) return;
  const seen = new Set(LNG.store.get(SEEN_KEY, []));
  newIds = new Set(bellAlerts.filter(a => !seen.has(a.id)).map(a => a.id));
  renderBell();
  // mark everything shown as seen; keep the list short (only ids still active, plus recent history)
  LNG.store.set(SEEN_KEY, [...new Set([...bellAlerts.map(a => a.id), ...seen])].slice(0, 200));
  syncBellDot();
}
$("#bell-btn").onclick = e => { e.stopPropagation(); togglePop(false); toggleBell(!$("#notifpop").classList.contains("open")); };
$("#notifpop").onclick = e => e.stopPropagation();
document.addEventListener("click", () => toggleBell(false));
document.addEventListener("keydown", e => { if (e.key === "Escape" && $("#notifpop").classList.contains("open")) { toggleBell(false); $("#bell-btn").focus(); } });
loadBell(); setInterval(loadBell, 5 * 60 * 1000);
LNG.on("location", () => loadBell());

// Browser notifications for new alerts while the site is open (turned on from Alert preferences)
const TOPIC_OF = { rain_flood: "rain_flood", storm: "storm", earthquake: "earthquake", local: "local" };
async function checkNotify() {
  const prefs = LNG.store.get("alertPrefs", {});
  if (!prefs.notify || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const d = await LNG.api("/api/feed"), seen = new Set(LNG.store.get("notified", []));
    (d.alerts || []).filter(a => !a.expired && a.near !== false && forMyArea(a) && (prefs.topics || []).includes(TOPIC_OF[a.category]) && !seen.has(a.id))
      .slice(0, 3).forEach(a => { new Notification(`${a.level === "high" ? "HIGH · " : ""}${a.title}`, { body: `${a.source} · ${a.area}`, tag: a.id }); seen.add(a.id); });
    LNG.store.set("notified", [...seen].slice(-200));
  } catch { /* try again later */ }
}
checkNotify(); setInterval(checkNotify, 180000);

// Notifications pop-up: the site checks first whether notifications are already on. If they are (or this browser cannot
// show them, or the person blocked them), nothing appears. If they are off, a pop-up offers to turn them on; "Not now"
// hides it for the rest of this visit.
function notifyIsOn() {
  const prefs = LNG.store.get("alertPrefs", {});
  return !!prefs.notify && "Notification" in window && Notification.permission === "granted";
}
async function turnOnNotify() {
  const prefs = LNG.store.get("alertPrefs", null) || { topics: ((LNG.user() || {}).preferences || {}).alert_topics || ["rain_flood", "earthquake", "local"] };
  let r = Notification.permission;
  if (r !== "granted") r = await Notification.requestPermission();
  prefs.notify = r === "granted"; LNG.store.set("alertPrefs", prefs);
  if (r !== "granted") { LNG.toast(r === "denied" ? "Notifications are blocked. You can allow them later in your browser's site settings." : "Notifications stay off."); return false; }
  try { const d = await LNG.api("/api/feed"); LNG.store.set("notified", (d.alerts || []).map(a => a.id)); } catch { /* only new alerts from now on */ }
  try { new Notification("Lilikas na ga?", { body: "Notifications are on. We will notify you about new alerts while the site is open." }); } catch { /* some phones only allow this from the app */ }
  LNG.emit("notify", true);
  return true;
}
function askNotify() {
  if (!("Notification" in window) || Notification.permission === "denied" || notifyIsOn()) return;
  if (/alert-preferences\.html$/.test(location.pathname)) return;
  try { if (sessionStorage.getItem("lilikas.notifyAsked")) return; } catch { /* private mode: ask */ }
  // one question at a time: wait until the "Share your location?" / "Pin your spot" box is closed
  if (document.querySelector("#locask, #pickmap, dialog.notify-dlg")) { setTimeout(askNotify, 1000); return; }
  const dlg = document.createElement("dialog");
  dlg.className = "notify-dlg"; dlg.setAttribute("aria-labelledby", "nd-title");
  dlg.innerHTML = `<button class="nd-x" type="button" aria-label="Close">${icon("x")}</button>
    <span class="nd-ic">${icon("bell")}</span>
    <h2 id="nd-title">Turn on alert notifications?</h2>
    <p>Get a notification when a new rain, flood, earthquake or local alert is posted for your area while this site is open.
      We ask your browser for permission first, and you can turn them off anytime.</p>
    <p class="nd-fine">Delivery is not guaranteed and does not replace official channels.</p>
    <div class="nd-row"><button class="btn primary" type="button" data-nd="on">${icon("bell")} Turn on notifications</button>
      <button class="btn" type="button" data-nd="later">Not now</button></div>
    <a class="nd-link" href="alert-preferences.html">Choose which alerts</a>`;
  document.body.appendChild(dlg);
  const done = () => { try { sessionStorage.setItem("lilikas.notifyAsked", "1"); } catch { /* ignore */ } dlg.close(); dlg.remove(); };
  dlg.querySelector(".nd-x").onclick = done;
  dlg.querySelector('[data-nd="later"]').onclick = done;
  dlg.addEventListener("cancel", done);
  dlg.querySelector('[data-nd="on"]').onclick = async () => { await turnOnNotify(); done(); };
  try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
}
setTimeout(askNotify, 1500);
window.LilikasNotify = { isOn: notifyIsOn, turnOn: turnOnNotify };

// Refresh the signed-in user's details once per page (session may have expired on the server after a restart)
if (LNG.user()) LNG.api("/api/auth/me").then(d => LNG.setUser(d.user)).catch(e => { if (e.status === 401) { LNG.store.del("session"); } });

LNG.hydrateIcons(document);
})();
