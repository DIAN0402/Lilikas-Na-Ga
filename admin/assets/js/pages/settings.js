/* Settings: my account (change password) and system status (database, AI, alert feeds, capacity simulator). */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("settings.html");
if (!staff) return;

$("#acct").innerHTML = `
  <div style="display:flex;gap:14px;align-items:center"><span class="avatar" style="width:52px;height:52px;font-size:18px">${esc(staff.initials)}</span>
    <span class="stack"><b style="font-size:18px">${esc(staff.name)}</b><small>${esc(staff.email || "Signed in with the admin key")}</small></span></div>
  <div class="chips">${pill(staff.role_label, "navy")}${pill(staff.area ? "Brgy. " + staff.area : "Whole city", "")}
    ${staff.permissions.includes("post_alerts") ? pill("Can post alerts", "green", true) : pill("Cannot post alerts", "")}</div>`;

$("#pw-save").onclick = async () => {
  const msg = $("#pw-msg");
  if ($("#pw-new").value !== $("#pw-new2").value) { msg.className = "msg err"; msg.textContent = "The new passwords do not match."; return; }
  try {
    const d = await A.api("/api/staff/password", { method: "POST", body: { current: $("#pw-cur").value, new: $("#pw-new").value } });
    A.setSession(d.token, d.expires_in, staff);
    ["#pw-cur", "#pw-new", "#pw-new2"].forEach(s => $(s).value = "");
    msg.className = "msg ok"; msg.textContent = "Password changed. Other devices were signed out.";
  } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
};

async function status() {
  try {
    const h = await A.api("/api/health");
    const rows = [
      ["Database", h.database === "postgresql" ? "Neon (PostgreSQL), shared with the team" : "Local SQLite file on this computer", h.database === "postgresql" ? "green" : "amber"],
      ["Earthquake alerts", h.alerts.earthquakes.last_error ? "Problem: " + h.alerts.earthquakes.last_error : h.alerts.earthquakes.last_ok ? "Working, last checked " + A.fmtTime(h.alerts.earthquakes.last_ok, true) : "Waiting for the first check", h.alerts.earthquakes.last_error ? "red" : h.alerts.earthquakes.last_ok ? "green" : "amber"],
      ["Storm alerts", !h.alerts.storms.configured ? "Off (no BAGYO_API_KEY)" : h.alerts.storms.last_error ? "Problem: " + h.alerts.storms.last_error : "Working", !h.alerts.storms.configured ? "" : h.alerts.storms.last_error ? "red" : "green"],
    ];
    let ai = null;
    try { ai = await A.api("/api/admin/assist/status"); } catch { /* shown below */ }
    rows.push(["Lilikas Assist AI", ai ? (ai.enabled ? `On: ${ai.model} via ${ai.provider}${ai.last_error ? ", last problem: " + ai.last_error : ""}` : "Off, simple rules only") : "Unknown", ai && ai.enabled && !ai.last_error ? "green" : "amber"]);
    $("#sys").innerHTML = rows.map(([k, v, kind]) => `<div class="list-row"><span class="stack"><b>${esc(k)}</b><small>${esc(v)}</small></span>${pill(kind === "green" ? "OK" : kind === "red" ? "Check" : "Note", kind, true)}</div>`).join("");
  } catch (e) { $("#sys").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}
$("#aitest").onclick = async () => {
  $("#aiout").className = "msg"; $("#aiout").textContent = "Calling the AI…";
  try {
    const d = await A.api("/api/assist/ai?check=1", { timeout: 45000 }), c = d.check || {};
    $("#aiout").className = c.ok ? "msg ok" : "msg err";
    $("#aiout").textContent = c.ok ? `Working: ${d.model} answered in ${c.ms} ms.` : `Not working: ${c.error || "no answer"}`;
    status();
  } catch (e) { $("#aiout").className = "msg err"; $("#aiout").textContent = e.message; }
};
async function sim(mode) {
  try {
    const d = mode ? await A.api("/api/sim", { method: "POST", body: { mode } }) : await A.api("/api/sim");
    $("#sim").innerHTML = [["calm", "Calm"], ["storm", "Storm surge"], ["paused", "Paused"]].map(([k, l]) => `<button class="chip ${d.mode === k ? "on" : ""}" data-m="${k}">${l}</button>`).join("");
    $$("#sim [data-m]").forEach(b => b.onclick = () => sim(b.dataset.m));
  } catch (e) { $("#sim").innerHTML = `<span class="error">${esc(e.message)}</span>`; }
}
$("#signout").onclick = A.logout;
status(); sim();
})();
