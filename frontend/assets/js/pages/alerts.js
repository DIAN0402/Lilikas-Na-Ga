/* Alerts for your area (Figma: Alerts · Desktop) */
(() => {
"use strict";
const { $, $$, esc, icon, api, fmtTime } = LNG;
const TABS = [["all", "All"], ["rain", "Rain & flood"], ["quake", "Earthquake"], ["local", "Local advice"], ["past", "Past alerts"]];
const IN = { all: a => !a.expired, rain: a => !a.expired && (a.category === "rain_flood" || a.category === "storm"), quake: a => !a.expired && a.category === "earthquake",
  local: a => !a.expired && a.category === "local", past: a => a.expired };
const LEVEL = a => a.expired ? ["expired", "Expired", "clock"] : a.level === "high" ? ["high", a.level_label || "High · Prepare", "alert"] : ["advisory", "Advisory", "info"];
let feed = [], tab = "all", selId = decodeURIComponent(location.hash.slice(1)) || null;

// opened from a bell notification while already on this page
window.addEventListener("hashchange", () => { const id = decodeURIComponent(location.hash.slice(1)); if (id && feed.some(a => a.id === id)) { tab = "all"; selId = id; openId = id; render(); } });
function renderTabs() {
  $("#tabs").innerHTML = TABS.map(([k, label]) => {
    const n = feed.filter(IN[k]).length;
    return `<button class="fchip" role="tab" aria-selected="${k === tab}" aria-pressed="${k === tab}" data-tab="${k}">${label}${k === "all" ? ` · ${n}` : ""}</button>`;
  }).join("");
  $$("#tabs [data-tab]").forEach(b => b.onclick = () => { tab = b.dataset.tab; selId = null; openId = null; $("#list").scrollTop = 0; render(); });
}
// Phones and small tablets (one column): tapping an alert opens its details inside that same card, right under it,
// and tapping again closes it. Wider screens keep the list on the left and the details beside it.
const narrow = () => innerWidth < 1100;
let openId = narrow() ? (selId || null) : null;
function render() {
  renderTabs();
  const list = feed.filter(IN[tab]), small = narrow();
  if (!small && !list.find(a => a.id === selId)) selId = list[0] ? list[0].id : null;
  if (small && !list.find(a => a.id === openId)) openId = null;
  $("#list").innerHTML = list.map(a => {
    const [cls, lab, ic] = LEVEL(a), on = small ? a.id === openId : a.id === selId;
    return `<div class="card aitem ${on ? "sel" : ""} ${a.expired ? "exp" : ""}">
      <button type="button" class="ahead" data-id="${esc(a.id)}" aria-expanded="${on}">
      <span class="badge ${cls}">${icon(ic)} ${esc(lab)}</span><br><span class="t">${esc(a.title)}</span>
      <div class="src">${esc(a.source)}</div><div class="area">${esc(a.area)}</div>
      <div class="when">Issued ${fmtTime(a.issued, true)} · ${a.expired ? "Expired" : "Expires"} ${fmtTime(a.expires, true)}</div>${!a.expired && a.level === "high" ? '<span class="live"></span>' : ""}
      ${small ? `<span class="chev">${icon(on ? "up" : "down")}</span>` : ""}</button>
      ${small && on ? `<div class="ainline">${detailHtml(a, true)}</div>` : ""}</div>`;
  }).join("") || `<div class="card pad"><b>No ${tab === "past" ? "past" : "active"} alerts here.</b><p class="muted serif" style="margin:6px 0 0">${tab === "past" ? "Expired alerts appear here for reference." : "Nothing needs your attention right now. Keep checking official channels during bad weather."}</p></div>`;
  $$("#list [data-id]").forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    if (narrow()) { openId = openId === id ? null : id; selId = openId; }
    else selId = id;
    history.replaceState(null, "", selId ? "#" + encodeURIComponent(selId) : location.pathname);
    const top = b.getBoundingClientRect().top;
    render();
    // keep the tapped card where it was on screen (the list scrolls inside its own box)
    const nb = $(`#list [data-id="${CSS.escape(id)}"]`); if (nb) $("#list").scrollTop += nb.getBoundingClientRect().top - top;
  });
  LNG.applyI18n($("#list"));
  if (small) { $("#detail").hidden = true; return; }
  $("#detail").hidden = false;
  renderDetail(list.find(a => a.id === selId));
}
let wasNarrow = narrow();
addEventListener("resize", () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); openId = wasNarrow ? selId : null; render(); } });
function renderDetail(a) {
  const el = $("#detail");
  if (!a) { el.innerHTML = `<p class="muted serif">Select an alert to see what it means and what to do.</p>`; return; }
  el.innerHTML = detailHtml(a, false);
  LNG.applyI18n(el);
}
function detailHtml(a, inline) {
  const [cls, lab, ic] = LEVEL(a);
  return `${inline ? "" : `<span class="badge ${cls}">${icon(ic)} ${esc(lab)}</span>
    <h2>${esc(a.title)}</h2>`}<p class="sum">${esc(LNG.lang() === "fil" && a.summary_fil ? a.summary_fil : a.summary)}</p>
    <div class="facts"><div class="kv"><span>Source</span><span>${esc(a.source)}</span></div><div class="kv"><span>Affected area</span><span>${esc(a.area)}</span></div>
      <div class="kv"><span>Issued</span><span>${fmtTime(a.issued, true)} PHT</span></div><div class="kv"><span>${a.expired ? "Expired" : "Expires"}</span><span>${fmtTime(a.expires, true)} PHT</span></div></div>
    <h3 class="sec-title" data-i18n>What to do</h3>
    <div class="steps">${(a.steps || []).map((s, i) => `<div class="step"><span class="n">${i + 1}</span><div><b>${esc(s.title)}</b><span>${esc(s.text)}</span></div></div>`).join("") || `<p class="muted serif">Follow official instructions from local authorities.</p>`}</div>
    <div class="notice ${a.evac_order ? "" : "warn"}" style="${a.evac_order ? "background:var(--red);color:#fff;border-color:var(--red)" : ""}">${icon("info")}<span>${a.evac_order ? "An official evacuation order is in effect. Follow local authorities." : "No official evacuation order is in effect."}</span></div>
    <div class="row" style="margin-top:16px;flex-wrap:wrap"><a class="btn primary" href="preparedness.html">${icon("list")} Review preparedness steps</a>
      ${a.advisory_url ? `<a class="btn" href="${esc(a.advisory_url)}" target="_blank" rel="noopener">About this source ${icon("ext")}</a>` : `<a class="btn" href="methodology.html#alerts">About this source</a>`}</div>`;
}
async function load() {
  try { const d = await api("/api/feed", { onUpdate: f => { feed = f.alerts || []; render(); } }); feed = d.alerts || []; render(); }
  catch (e) { $("#list").innerHTML = `<div class="card pad"><div class="notice warn">${esc(e.message)}</div></div>`; $("#detail").innerHTML = ""; }
}
// ---------------------------------------------------------------- your reports (status set by the city team)
const RTYPE = { flood: "Flood", landslide: "Landslide", earthquake: "Earthquake", fire: "Fire", other: "Other emergency" };
const RSTEP = ["new", "verified", "responding", "resolved"];
const RSTATUS = {
  new: ["info", "Received", "The city team has your report and will check it."],
  verified: ["warn", "Verified", "The team checked your report and confirmed it."],
  responding: ["high", "Team responding", "Responders are on the way or working on it."],
  resolved: ["ok", "Resolved", "The team marked this as handled."],
  false_alarm: ["off", "Closed", "The team checked and found no emergency. Call 911 if you still need help."],
};
async function loadMine() {
  const box = $("#myrep-list"), mine = LNG.store.get("myReports", []), waiting = LNG.store.get("outbox", []);
  const queued = waiting.map(q => `<div class="rep"><div class="rep-top"><b>${esc(RTYPE[q.report_type] || "Report")}</b><span class="badge off">${icon("clock")} Waiting for signal</span></div>
    <small>Saved ${fmtTime(q.queued_at, true)}. It will be sent when you are back online.</small></div>`).join("");
  if (!mine.length) { box.innerHTML = queued || `<p class="muted serif" style="font-size:13px">No reports yet. Use <b>Hey Lilikas</b> or the red Report button to tell the city team what is happening.</p>`; return; }
  try {
    const d = await api("/api/assist/my-reports?refs=" + encodeURIComponent(mine.map(r => r.id + ":" + r.code).join(",")));
    const byId = Object.fromEntries((d.reports || []).map(r => [r.id, r]));
    box.innerHTML = queued + mine.map(m => {
      const r = byId[m.id]; if (!r) return "";
      const [cls, label, note] = RSTATUS[r.status] || RSTATUS.new, step = RSTEP.indexOf(r.status);
      return `<div class="rep"><div class="rep-top"><b>${esc(RTYPE[r.report_type] || "Report")}</b><span class="badge ${cls}">${esc(label)}</span></div>
        <small>Sent ${fmtTime(r.created, true)}${r.barangay ? " · " + esc(/^brgy/i.test(r.barangay) ? r.barangay : "Brgy. " + r.barangay) : ""}${r.status_changed ? " · updated " + fmtTime(r.status_changed, true) : ""} · Ref ${esc(r.id)}</small>
        <div class="track ${r.status === "false_alarm" ? "stop" : ""}">${RSTEP.map((_, i) => `<span class="${r.status === "false_alarm" || i <= step ? "on" : ""}"></span>`).join("")}</div>
        <small>${esc(note)}</small></div>`;
    }).join("");
  } catch (e) { box.innerHTML = queued + `<div class="notice warn">${esc(e.message)}</div>`; }
}
$("#myrep-refresh").onclick = loadMine;
load(); loadMine(); setInterval(load, 60000); setInterval(loadMine, 60000);
})();
