/* Admin Overview: key numbers, the city risk card, incoming reports and barangays to watch. Refreshes every 30 s. */
(async () => {
"use strict";
const A = window.ADM, { $, esc, icon, pill } = A;
const staff = await A.start("index.html");
if (!staff) return;

$("#hello").innerHTML = `${A.greeting()}, <span class="hl">${esc(staff.name.split(" ")[0])}!</span>`;
$("#actions").innerHTML = `<a class="btn" href="centers.html">${icon("home")}Update centers</a>` +
  (A.can("post_alerts") ? `<a class="btn primary" href="alerts.html#new">${icon("megaphone")}Post an alert</a>` : "");

function kpi(ic, kind, label, value, note) {
  return `<div class="card kpi"><div class="top-row"><span class="badge-ic ${kind}">${icon(ic)}</span>${esc(label)}</div>
    <div class="val">${esc(value)}</div><div class="kpi-note">${esc(note)}</div></div>`;
}

async function load() {
  let d;
  try { d = await A.api("/api/admin/overview", { onUpdate: draw }); }
  catch (e) { $("#kpis").innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; return; }
  draw(d);
}
function draw(d) {
  const k = d.kpis;
  $("#kpis").innerHTML =
    kpi("inbox", "", "New reports", k.reports_new, `${k.reports_last_hour} in the last hour`) +
    kpi("megaphone", "", "Live alerts", k.alerts_live, k.alerts_ending_soon ? `${k.alerts_ending_soon} end within 6 hours` : "None ending soon") +
    kpi("home", "green", "Evacuation centers open", `${k.centers_open} of ${k.centers_total}`, `${k.people_in_centers} people checked in`) +
    kpi("users", "amber", "Residents signed up", k.residents.toLocaleString(), `${k.residents_week} new this week`);

  $("#recent").innerHTML = d.recent_reports.length ? d.recent_reports.map(r => `
    <a class="list-row" href="reports.html#${esc(r.id)}" style="text-decoration:none">
      <span class="badge-ic">${icon(A.reportIcon(r))}</span>
      <span class="stack"><b>${r.life_in_danger ? "Life in danger · " : ""}${esc(A.reportTitle(r))}</b><small>${esc(A.brgy(r.barangay))} · ${esc(A.ago(r.created))}</small></span>
      ${A.statusPill(r.status)}</a>`).join("") : `<p class="empty">No reports in the last 7 days.</p>`;
  $("#newcount").innerHTML = k.reports_new ? pill(`${k.reports_new} new`, "red", true) : pill("All checked", "green");

  $("#watch").innerHTML = d.barangays.length ? `<table class="table"><thead><tr><th>Barangay</th><th>Open reports</th>
      <th>Life in danger</th><th>What was reported</th><th>Latest</th></tr></thead><tbody>${d.barangays.map(w => `
      <tr class="click" data-b="${esc(w.barangay)}"><td><b>${esc(A.brgy(w.barangay === "Location only" ? "" : w.barangay))}</b></td>
        <td>${w.open_reports}</td><td>${w.life_in_danger ? pill(w.life_in_danger + " report" + (w.life_in_danger > 1 ? "s" : ""), "red", true) : pill("None", "")}</td>
        <td>${w.types.map(t => esc((A.REPORT_TYPE[t.type] || A.REPORT_TYPE.other)[0] + (t.count > 1 ? " ×" + t.count : ""))).join(", ")}</td>
        <td class="time">${esc(A.ago(w.latest))}</td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">No open reports in the last 24 hours.</p>`;
  document.querySelectorAll("#watch tr[data-b]").forEach(tr => tr.onclick = () => { location.href = "reports.html?q=" + encodeURIComponent(tr.dataset.b); });
}

async function risk() {
  const el = $("#risk");
  try {
    const d = await A.api("/api/admin/city-risk", { timeout: 40000, onUpdate: drawRisk }); drawRisk(d);
  } catch (e) {
    el.innerHTML = `<span class="label-pill">${icon("alert")}City risk level today</span><h2>Not available</h2><p>${esc(e.message)}</p>
      <div class="grow"></div><div class="actions"><button class="btn ghost" id="retry">Try again</button></div>`;
    $("#retry").onclick = risk;
  }
}
function drawRisk(d) {
  const el = $("#risk"), r = d.risk;
  {
    el.innerHTML = `<span class="label-pill">${icon("alert")}City risk level today · Poblacion</span>
      <h2>${esc(r.title)}</h2><p>${esc(r.text)}</p>
      <div class="facts">
        <div class="fact"><small>Temperature now</small><b>${d.rain && d.rain.temp_c != null ? esc(d.rain.temp_c) + "°C" : "No reading"}</b></div>
        <div class="fact"><small>Flood susceptibility</small><b>${esc(r.susceptibility || "Not assessed")}</b></div>
        <div class="fact"><small>Evacuation order</small><b>${d.evacuation_order && d.evacuation_order.active ? "Active" : "None"}</b></div>
      </div>
      ${r.factors && r.factors.length ? `<div class="chips">${r.factors.map(f => `<span class="pill" style="background:rgb(255 255 255 / 10%);color:#fff">${esc(f)}</span>`).join("")}</div>` : ""}
      <div class="grow"></div>
      <div class="actions">${A.can("post_alerts") ? `<a class="btn primary" href="alerts.html#new">${icon("megaphone")}Post an alert</a>` : ""}
        <a class="btn ghost" href="centers.html">${icon("map")}Open hazard map</a></div>`;
  }
}

load(); risk();
setInterval(load, 30000);
})();
