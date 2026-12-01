/* Residents & staff: residents as counts per barangay (never names or contacts), and staff accounts with roles. */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("staff.html");
if (!staff) return;
const mayManage = A.can("manage_staff");
const ROLE_KIND = { city_admin: "navy", alert_officer: "red", barangay_staff: "", responder: "amber" };
let roles = {}, people = [];

$("#actions").innerHTML = mayManage ? `<button class="btn primary" id="invite">${icon("userPlus")}Add staff</button>` : "";
if ($("#invite")) $("#invite").onclick = invite;

async function residents() {
  try {
    const r = await A.api("/api/admin/residents"), share = A.pct(r.with_location, r.total), alerts = A.pct(r.alerts_on, r.total);
    const s = await A.api("/api/admin/staff").catch(() => ({ staff: [] }));
    const posters = s.staff.filter(x => x.active && x.permissions.includes("post_alerts")).length;
    $("#kpis").innerHTML = [
      ["users", "", "Residents signed up", r.total.toLocaleString(), `${r.new_this_week} new this week`],
      ["pin", "green", "Sharing their location", r.total ? share + "%" : "0", `${r.with_location.toLocaleString()} residents`],
      ["bell", "amber", "Alerts turned on", r.total ? alerts + "%" : "0", `${r.alerts_on.toLocaleString()} residents`],
      ["shield", "", "Staff accounts", s.staff.filter(x => x.active).length, `${posters} can post alerts`],
    ].map(([ic, k, l, v, n]) => `<div class="card kpi"><div class="top-row"><span class="badge-ic ${k}">${icon(ic)}</span>${esc(l)}</div>
      <div class="val">${esc(v)}</div><div class="kpi-note">${esc(n)}</div></div>`).join("");
    const max = Math.max(1, ...r.by_barangay.map(b => b.count));
    $("#bybrgy").innerHTML = r.by_barangay.length ? r.by_barangay.slice(0, 15).map(b => `
      <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;font-weight:600;font-size:13px">
        <span>${esc(b.barangay === "Not set" ? "Barangay not set" : "Brgy. " + b.barangay)}</span><b>${b.count}</b></div>
        <div class="bar ${b.barangay === "Not set" ? "gray" : ""}" style="width:100%"><i style="width:${A.pct(b.count, max)}%"></i></div></div>`).join("")
      + (r.by_barangay.length > 15 ? `<span class="muted serif" style="font-size:12px">and ${r.by_barangay.length - 15} more barangays</span>` : "")
      : `<p class="empty">No residents have signed up yet.</p>`;
  } catch (e) { $("#kpis").innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p></div>`; }
}

async function staffList() {
  try {
    const d = await A.api("/api/admin/staff"); roles = d.roles; people = d.staff;
    $("#stable").innerHTML = `<table class="table"><thead><tr><th>Name</th><th>Role</th><th>Area</th><th>Post alerts</th><th>Active</th><th>Last active</th>${mayManage ? "<th></th>" : ""}</tr></thead>
      <tbody>${people.map(p => `<tr data-id="${esc(p.id)}" style="${p.active ? "" : "opacity:.55"}">
        <td><div style="display:flex;gap:10px;align-items:center"><span class="avatar ${p.id === staff.id ? "" : "soft"}" style="width:36px;height:36px;font-size:12px">${esc(p.initials)}</span>
          <span class="stack"><b>${esc(p.name)}${p.id === staff.id ? " (you)" : ""}</b><small>${esc(p.email)}</small></span></div></td>
        <td>${mayManage ? `<select class="input sm role" style="min-width:150px">${Object.entries(roles).map(([k, l]) => `<option value="${k}" ${k === p.role ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>` : pill(p.role_label, ROLE_KIND[p.role])}</td>
        <td>${mayManage ? `<input class="input sm area" value="${esc(p.area)}" placeholder="Whole city" style="width:120px">` : esc(p.area ? "Brgy. " + p.area : "Whole city")}</td>
        <td><label class="toggle" title="${p.role === "city_admin" || p.role === "alert_officer" ? "This role can always post alerts" : "Allow this person to publish alerts"}">
          <input type="checkbox" class="post" ${p.permissions.includes("post_alerts") ? "checked" : ""} ${!mayManage || p.role === "city_admin" || p.role === "alert_officer" ? "disabled" : ""}><span></span></label></td>
        <td><label class="toggle"><input type="checkbox" class="act" ${p.active ? "checked" : ""} ${!mayManage || p.id === staff.id ? "disabled" : ""}><span></span></label></td>
        <td class="time">${esc(A.ago(p.last_active))}</td>
        ${mayManage ? `<td>${p.id === staff.id ? "" : `<button class="btn sm quiet reset" title="Set a new temporary password">${icon("lock")}Reset</button>`}</td>` : ""}</tr>`).join("")}</tbody></table>`;
    if (!mayManage) return;
    $$("#stable tr[data-id]").forEach(tr => {
      const id = tr.dataset.id, put = body => A.api("/api/admin/staff/" + id, { method: "PUT", body })
        .then(() => { A.toast("Saved"); staffList(); residents(); }).catch(e => { A.toast(e.message); staffList(); });
      $(".role", tr).onchange = e => put({ role: e.target.value });
      $(".area", tr).onchange = e => put({ area: e.target.value });
      $(".post", tr).onchange = e => put({ can_post_alerts: e.target.checked });
      $(".act", tr).onchange = e => put({ active: e.target.checked });
      if ($(".reset", tr)) $(".reset", tr).onclick = () => {
        const pw = makePassword(), who = people.find(p => p.id === id);
        const m = A.modal(`<div class="card-head"><h2 class="card-title">New password for ${esc(who.name)}</h2><button class="btn sm quiet" data-close>${icon("x")}</button></div>
          <p class="serif muted" style="margin:0">They will be signed out everywhere. Give them this password in person.</p>
          <input class="input" id="r-pw" value="${pw}">
          <div class="actions" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="r-save">${icon("lock")}Set password</button></div>
          <span class="msg err" id="r-msg"></span>`);
        $("#r-save", m.el).onclick = () => A.api("/api/admin/staff/" + id, { method: "PUT", body: { password: $("#r-pw", m.el).value } })
          .then(() => { navigator.clipboard && navigator.clipboard.writeText($("#r-pw", m.el).value).catch(() => {}); m.close(); A.toast("Password set and copied"); })
          .catch(e => { $("#r-msg", m.el).textContent = e.message; });
      };
    });
  } catch (e) { $("#stable").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function makePassword() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789", a = new Uint32Array(14);
  crypto.getRandomValues(a); return [...a].map(n => abc[n % abc.length]).join("");
}
function invite() {
  const pw = makePassword();
  const m = A.modal(`
    <div class="card-head"><h2 class="card-title">Add a staff account</h2><button class="btn sm quiet" data-close>${icon("x")}</button></div>
    <div class="row2"><label class="field"><span>Full name</span><input id="i-name" maxlength="80" placeholder="Liza Cruz"></label>
      <label class="field"><span>Work email</span><input id="i-email" type="email" placeholder="name@batangascity.gov.ph"></label></div>
    <div class="row2"><label class="field"><span>Role</span><select id="i-role">${Object.entries(roles).map(([k, l]) => `<option value="${k}" ${k === "barangay_staff" ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label class="field"><span>Barangay (leave empty for the whole city)</span><input id="i-area" placeholder="Wawa"></label></div>
    <label class="check"><input type="checkbox" id="i-post"> Can publish alerts</label>
    <label class="field"><span>Temporary password</span><div style="display:flex;gap:8px"><input class="input" id="i-pw" value="${pw}">
      <button class="btn" id="i-copy" type="button">${icon("copy")}Copy</button></div>
      <small class="muted serif">Give it to them in person. They can change it in Settings after logging in.</small></label>
    <div class="actions" style="justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn primary" id="i-save">${icon("userPlus")}Create account</button></div>
    <span class="msg err" id="i-msg"></span>`);
  $("#i-copy", m.el).onclick = () => navigator.clipboard.writeText($("#i-pw", m.el).value).then(() => A.toast("Password copied"));
  $("#i-save", m.el).onclick = async () => {
    const body = { name: $("#i-name", m.el).value, email: $("#i-email", m.el).value, role: $("#i-role", m.el).value,
      area: $("#i-area", m.el).value, can_post_alerts: $("#i-post", m.el).checked, password: $("#i-pw", m.el).value };
    try { await A.api("/api/admin/staff", { method: "POST", body }); m.close(); A.toast(`Account created for ${body.name}`); staffList(); residents(); }
    catch (e) { $("#i-msg", m.el).textContent = e.message; }
  };
}

residents(); staffList();
})();
