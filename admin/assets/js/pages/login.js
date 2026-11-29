/* Staff log-in. When there are no staff accounts yet, the same page sets up the first city admin
   (that needs the admin key printed in the backend window). */
(async () => {
"use strict";
const A = window.ADM, { $, esc } = A;
const next = new URLSearchParams(location.search).get("next") || "index.html";
const go = () => location.replace(/^[a-z]+\.html(#.*)?$/.test(next) ? next : "index.html");
A.hydrateIcons();
if (A.session()) {
  try { await A.api("/api/staff/me", { quiet401: true }); return go(); } catch { A.store.del("session"); }
}

let setup = false;
try { setup = (await A.api("/api/staff/setup")).needed; }
catch (e) { $("#err").textContent = e.message; }
$("#login").hidden = setup;
$("#setup").hidden = !setup;

$("#login").onsubmit = async e => {
  e.preventDefault();
  const btn = $("#go"); btn.disabled = true; $("#err").textContent = "";
  try {
    const d = await A.api("/api/staff/login", { method: "POST", body: { email: $("#email").value, password: $("#password").value, remember: $("#remember").checked } });
    A.setSession(d.token, d.expires_in, d.staff); go();
  } catch (err) { $("#err").textContent = err.message; btn.disabled = false; }
};
$("#show").onclick = () => { const p = $("#password"); p.type = p.type === "password" ? "text" : "password"; $("#show").textContent = p.type === "password" ? "Show" : "Hide"; };

$("#setup").onsubmit = async e => {
  e.preventDefault();
  $("#serr").textContent = "";
  if ($("#s-pw").value !== $("#s-pw2").value) { $("#serr").textContent = "The passwords do not match."; return; }
  try {
    const d = await A.api("/api/staff/setup", { method: "POST", body: { admin_key: $("#s-key").value, name: $("#s-name").value,
      email: $("#s-email").value, password: $("#s-pw").value } });
    A.setSession(d.token, d.expires_in, d.staff); go();
  } catch (err) { $("#serr").textContent = err.message; }
};
$("#forgot").onclick = e => { e.preventDefault(); $("#err").innerHTML = esc("Ask a city admin to set a new temporary password for you in Residents & staff."); };
})();
