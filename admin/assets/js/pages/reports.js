/* Reports from Lilikas Assist: the queue on the left, the selected report on the right. Refreshes every 20 s. */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("reports.html");
if (!staff) return;

const FILTERS = [["all", "All"], ["new", "New"], ["verified", "Verified"], ["responding", "Responding"], ["resolved", "Resolved"], ["false_alarm", "False alarm"]];
const state = { rows: [], status: "all", q: new URLSearchParams(location.search).get("q") || "", type: "", range: "7", sel: location.hash.slice(1) || null };
let map, marker, staffNames = [];

$("#actions").innerHTML = `<button class="btn" id="export">${icon("download")}Export CSV</button>`;
$("#q").value = state.q;
$("#q").oninput = () => { state.q = $("#q").value.trim(); render(); };
$("#type").onchange = () => { state.type = $("#type").value; render(); };
$("#range").onchange = () => { state.range = $("#range").value; render(); };
$("#export").onclick = exportCsv;

const norm = s => s === "seen" ? "verified" : s;
function visible() {
  const since = state.range === "all" ? 0 : Date.now() - (+state.range) * 86400000;
  const q = state.q.toLowerCase();
  return state.rows.filter(r => new Date(r.created).getTime() >= since
    && (!state.type || r.report_type === state.type)
    && (!q || [r.barangay, r.quote, r.translation, r.location_note, r.id, r.assigned_to].join(" ").toLowerCase().includes(q)));
}

async function load() {
  try {
    state.rows = (await A.api("/api/admin/reports")).reports;
    render();
  } catch (e) { $("#queue").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function render() {
  const rows = visible();
  const count = s => s === "all" ? rows.length : rows.filter(r => norm(r.status) === s).length;
  $("#filters").innerHTML = FILTERS.map(([k, label]) => `<button class="chip solid ${state.status === k ? "on" : ""}" data-f="${k}">${label}<b>${count(k)}</b></button>`).join("");
  $$("#filters [data-f]").forEach(b => b.onclick = () => { state.status = b.dataset.f; render(); });
  const shown = rows.filter(r => state.status === "all" || norm(r.status) === state.status);
  if (!state.sel || !state.rows.some(r => r.id === state.sel)) state.sel = shown[0] ? shown[0].id : null;
  $("#queue").innerHTML = shown.length ? shown.map(r => `
    <button class="queue-row ${r.id === state.sel ? "sel" : ""} ${r.life_in_danger && ["new", "verified", "seen", "responding"].includes(r.status) ? "danger" : ""}" data-id="${esc(r.id)}">
      <span class="badge-ic ${r.queued_at ? "amber" : ""}">${icon(r.queued_at ? "wifiOff" : A.reportIcon(r))}</span>
      <span class="stack"><b>${esc(A.reportTitle(r))}</b><small>${esc(A.brgy(r.barangay))} · ${r.quote ? "by voice or text" : "tap report"}${r.queued_at ? ", saved offline" : ""}</small></span>
      <span class="time" style="width:86px">${esc(A.fmtTime(r.created, Date.now() - new Date(r.created) > 86400000))}</span>
      <span style="width:96px;text-align:right">${A.statusPill(r.status)}</span></button>`).join("")
    : `<p class="empty">No reports match these filters.</p>`;
  $$("#queue [data-id]").forEach(b => b.onclick = () => { state.sel = b.dataset.id; history.replaceState(null, "", "#" + state.sel); render(); });
  detail(state.rows.find(r => r.id === state.sel));
}

function detail(r) {
  const el = $("#detail");
  if (!r) { el.innerHTML = `<p class="empty">Choose a report to see the details.</p>`; return; }
  const open = ["new", "verified", "seen", "responding"].includes(r.status);
  el.innerHTML = `
    <div class="card-head"><h2 class="card-title">${esc(A.reportTitle(r))}</h2>${A.statusPill(r.status)}</div>
    ${r.life_in_danger ? `<div class="banner">${icon("alert")}The resident said someone's life is in danger.</div>` : ""}
    <div class="meta">
      <div>${icon("pin")}${esc(A.brgy(r.barangay))}${r.location_note ? ", " + esc(r.location_note) : ""}</div>
      <div>${icon("clock")}Sent ${esc(A.fmtTime(r.created, true))}${r.queued_at ? ", saved offline and sent when signal returned" : ""}</div>
      <div>${icon("users")}${r.people_count ? esc(r.people_count) + " people there" : "Number of people not stated"}${r.family_contacts ? ` · ${esc(r.family_contacts)} family contacts told` : ""}</div>
      ${r.assigned_to ? `<div>${icon("shield")}Assigned to ${esc(r.assigned_to)}</div>` : ""}
    </div>
    ${r.quote ? `<div class="box"><span class="label-sm">${icon("mic")}What they said</span><p class="quote">“${esc(r.quote)}”</p>
      ${r.translation ? `<span class="serif muted" style="font-size:13px">${esc(r.translation)}</span>` : ""}</div>` : ""}
    <div class="map small" id="rmap"></div>
    <a class="link" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lon}#map=17/${r.lat}/${r.lon}">${icon("ext")}Open in OpenStreetMap</a>
    <label class="field"><span>Note for the team <b class="req">Required</b></span>
      <textarea id="note" rows="2" required aria-required="true" placeholder="What was checked, done or needed (needed before changing the status)"></textarea>
      <small class="err" id="note-err" hidden>Write a note first. Every status change needs a note.</small></label>
    <div class="row2">
      <button class="btn primary" data-s="${r.status === "new" ? "verified" : r.status === "verified" || r.status === "seen" ? "responding" : "resolved"}" ${open ? "" : "hidden"}>
        ${icon("check")}${r.status === "new" ? "Verify report" : r.status === "responding" ? "Mark resolved" : "Mark responding"}</button>
      <button class="btn" data-s="new" ${open ? "hidden" : ""}>${icon("inbox")}Reopen</button>
      <button class="btn" data-s="resolved" ${open && r.status !== "responding" ? "" : "hidden"}>${icon("check")}Resolve</button>
    </div>
    <label class="field"><span>Assigned team or person</span>
      <div style="display:flex;gap:8px"><input class="input" id="assign" list="teams" value="${esc(r.assigned_to || "")}" placeholder="Rescue team 2 or a staff name">
      <button class="btn" id="assign-save">Save</button></div></label>
    <datalist id="teams">${["Rescue team 1", "Rescue team 2", "Barangay tanod", "City DRRMO", ...staffNames].map(n => `<option value="${esc(n)}">`).join("")}</datalist>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <button class="btn sm" id="note-save">${icon("plus")}Add note only</button>
      ${open ? `<button class="link" data-s="false_alarm">${icon("x")}Mark as false alarm</button>` : ""}</div>
    ${(r.notes || []).length ? `<div><p class="sub-title">Notes</p><ul class="hist">${r.notes.map(n => `<li><span>${esc(A.fmtTime(n.at, true))}</span><b>${esc(n.by)}:</b> ${esc(n.text)}</li>`).join("")}</ul></div>` : ""}
    ${(r.history || []).length ? `<div><p class="sub-title">History</p><ul class="hist">${r.history.slice().reverse().map(h => `<li><span>${esc(A.fmtTime(h.at, true))}</span>${esc(h.by)} · ${esc(h.what)}</li>`).join("")}</ul></div>` : ""}
    <span class="muted" style="font-size:12px">Report ${esc(r.id)}</span>`;
  // a note is required: status buttons and "Add note only" do nothing until the note box has text
  const noteText = () => {
    const t = $("#note").value.trim();
    $("#note-err").hidden = !!t; $("#note").classList.toggle("invalid", !t);
    if (!t) $("#note").focus();
    return t;
  };
  $("#note").oninput = () => { if ($("#note").value.trim()) { $("#note-err").hidden = true; $("#note").classList.remove("invalid"); } };
  $$("[data-s]", el).forEach(b => b.onclick = () => { const t = noteText(); if (t) change(r.id, { status: b.dataset.s, note: t }); });
  $("#assign-save").onclick = () => change(r.id, { assigned_to: $("#assign").value.trim() });
  $("#note-save").onclick = () => { const t = noteText(); if (t) change(r.id, { note: t }); };
  drawMap(r);
}

function drawMap(r) {
  const host = $("#rmap");
  if (!window.L || !host) return;
  if (map) { map.remove(); map = null; }
  map = L.map(host, { zoomControl: false, attributionControl: false, scrollWheelZoom: false }).setView([r.lat, r.lon], 16);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
  marker = L.marker([r.lat, r.lon], { icon: L.divIcon({ className: "", html: `<div class="pin" style="background:#d32f2f">${icon("pin")}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(map);
}

async function change(id, body) {
  try {
    const row = await A.api("/api/admin/reports/" + encodeURIComponent(id), { method: "POST", body });
    state.rows = state.rows.map(r => r.id === id ? row : r);
    A.toast(body.status ? "Report updated, note saved" : body.note ? "Note added" : body.assigned_to !== undefined ? "Saved" : "Report updated");
    render();
  } catch (e) { A.toast(e.message); }
}

function exportCsv() {
  const cols = ["id", "created", "status", "report_type", "water_level", "barangay", "location_note", "people_count", "life_in_danger", "assigned_to", "lat", "lon", "quote", "translation"];
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [cols.join(","), ...visible().map(r => cols.map(c => q(r[c])).join(","))].join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "lilikas-reports.csv" });
  a.click(); URL.revokeObjectURL(a.href);
}

A.api("/api/admin/staff").then(d => { staffNames = d.staff.filter(s => s.active).map(s => s.name); }).catch(() => {});
await load();
setInterval(() => { if (!document.activeElement || !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) load(); }, 20000);
})();
