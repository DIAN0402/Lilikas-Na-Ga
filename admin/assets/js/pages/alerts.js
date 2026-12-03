/* Alerts: staff alerts (live and ended), other alerts residents see, and the form to publish a new one. */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("alerts.html");
if (!staff) return;
const mayPost = A.can("post_alerts");

const KINDS = [["rain_flood", "Rain & flood", "rain"], ["local", "Local advice", "megaphone"]];
const SOURCES = ["PAGASA", "PHIVOLCS", "City DRRMO", "Barangay"];
const f = { kind: "rain_flood", level: "advisory", barangays: [], steps: [{ title: "", text: "" }] };
let tab = "live", data = { alerts: [], feed: [] }, suggestions = [];

$("#actions").innerHTML = mayPost ? `<a class="btn primary" href="#new" id="newbtn">${icon("plus")}New alert</a>` : "";
if ($("#newbtn")) $("#newbtn").onclick = e => { e.preventDefault(); $("#a-title").focus(); };

async function load() {
  try { data = await A.api("/api/admin/alerts"); render(); }
  catch (e) { $("#alist").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

function render() {
  const live = data.alerts.filter(a => !a.expired), ended = data.alerts.filter(a => a.expired);
  const other = data.feed.filter(a => !["rain_flood", "local"].includes(a.category) && !a.expired);
  $("#tabs").innerHTML = [["live", "Live", live.length], ["ended", "Ended", ended.length], ["other", "From PHIVOLCS and storms", other.length]]
    .map(([k, l, n]) => `<button class="chip solid ${tab === k ? "on" : ""}" data-t="${k}">${l}<b>${n}</b></button>`).join("");
  $$("#tabs [data-t]").forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
  const rows = tab === "live" ? live : tab === "ended" ? ended : other;
  $("#alist").innerHTML = rows.length ? rows.map(a => `
    <div class="list-row" style="align-items:flex-start">
      <span style="width:4px;align-self:stretch;border-radius:4px;background:${a.expired ? "#9aa7b6" : a.level === "high" ? "var(--red)" : "var(--amber-dot)"}"></span>
      <div class="stack" style="display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-size:15px;font-weight:800">${esc(a.title)}</b>
          ${a.expired ? pill("Ended", "") : pill(a.level_label, a.level === "high" ? "solid" : "amber")}${a.evac_order ? pill("Evacuation order", "red", true) : ""}</div>
        ${a.summary ? `<small style="font-size:13px">${esc(a.summary)}</small>` : ""}
        <div class="chips" style="gap:14px;color:var(--slate);font-size:12px;font-weight:500">
          <span>${icon("pin")} ${esc(a.area)}</span>
          <span>${icon("clock")} ${a.expired ? "Ended " + esc(A.fmtTime(a.expires, true)) : "Ends " + esc(A.fmtTime(a.expires, true))}</span>
          <span>${icon("shield")} Source: ${esc(a.source || "Not set")}</span>
          ${a.created_by ? `<span>${icon("user")} Posted by ${esc(a.created_by)}</span>` : ""}</div>
      </div>
      ${tab !== "other" && mayPost ? `<div class="actions">${a.expired ? "" : `<button class="btn sm" data-end="${esc(a.id)}">End now</button>`}
        <button class="btn sm quiet" data-del="${esc(a.id)}" title="Remove from the list">${icon("trash")}</button></div>` : ""}
    </div>`).join("") : `<p class="empty">${tab === "live" ? "No live staff alerts. Residents only see automatic alerts right now." : tab === "ended" ? "No ended alerts yet." : "No earthquake or storm alerts right now."}</p>`;
  $$("[data-end]").forEach(b => b.onclick = async () => {
    if (!A.confirmTwice(b, "Click again to end")) return;
    try { await A.api(`/api/admin/alerts/${b.dataset.end}/end`, { method: "POST" }); A.toast("Alert ended"); load(); } catch (e) { A.toast(e.message); }
  });
  $$("[data-del]").forEach(b => b.onclick = async () => {
    if (!A.confirmTwice(b, "Remove?")) return;
    try { await A.api(`/api/admin/alerts/${b.dataset.del}`, { method: "DELETE" }); A.toast("Alert removed"); load(); } catch (e) { A.toast(e.message); }
  });
}

// ---------------------------------------------------------------- composer
function composer() {
  const el = $("#composer");
  if (!mayPost) {
    el.innerHTML = `<div class="card-head"><h2 class="card-title">New alert</h2></div>
      <div class="note">${icon("lock")}Your account cannot publish alerts. A city admin can turn on Post alerts for you in Residents &amp; staff.</div>`;
    return;
  }
  el.innerHTML = `
    <div class="card-head"><h2 class="card-title" id="new">New alert</h2>${pill("Draft", "")}</div>
    <div class="field"><span>Type</span><div class="chips" id="kinds"></div></div>
    <div class="field"><span>Alert level</span><div class="chips" id="levels"></div></div>
    <label class="field"><span>Title</span><input id="a-title" maxlength="100" placeholder="Flood warning for low areas"></label>
    <label class="field"><span>Message in English</span><textarea id="a-sum" maxlength="400" placeholder="What is happening and what people should do"></textarea></label>
    <label class="field"><span>Message in Filipino</span><textarea id="a-fil" maxlength="400" placeholder="Ano ang nangyayari at ano ang dapat gawin"></textarea></label>
    <div class="field"><span>Steps residents see (up to 3)</span><div id="steps" style="display:flex;flex-direction:column;gap:8px"></div>
      <button class="link" id="addstep" type="button">${icon("plus")}Add a step</button></div>
    <div class="field"><span>Send to</span><div class="chips" id="brgys"></div>
      <div style="display:flex;gap:8px"><input class="input" id="brgy-in" list="brgy-list" placeholder="Type a barangay and press Enter">
      <button class="btn" id="brgy-add" type="button">${icon("plus")}Add</button></div><datalist id="brgy-list"></datalist>
      <small class="muted serif">Leave empty to send to the whole city.</small></div>
    <div class="row2">
      <label class="field"><span>Source</span><input id="a-src" list="src-list" value="PAGASA"><datalist id="src-list">${SOURCES.map(s => `<option value="${s}">`).join("")}</datalist></label>
      <label class="field"><span>Ends after (hours)</span><input id="a-hours" type="number" min="0.5" max="168" step="0.5" value="6"></label></div>
    <label class="check"><input type="checkbox" id="a-evac"> This is an official evacuation order</label>
    <p class="hint" style="margin:8px 0 0">Evacuation orders and local advice are also sent by SMS or email to the contacts residents saved. Rain &amp; flood posts are sent only when the source names a local government unit (city, barangay, municipal).</p>
    <div class="box"><span class="label-sm">${icon("eye")}What residents will see</span><div id="preview"></div>
      <span class="muted serif" style="font-size:12px" id="reach">Counting residents…</span></div>
    <div class="row2"><button class="btn" id="clear" type="button">Clear</button><button class="btn primary" id="publish" type="button">${icon("send")}Publish alert</button></div>
    <span class="msg" id="pmsg"></span>`;
  drawChoices(); drawSteps(); drawBrgys(); preview();
  ["#a-title", "#a-sum", "#a-fil", "#a-src", "#a-hours", "#a-evac"].forEach(s => $(s).addEventListener("input", preview));
  $("#addstep").onclick = () => { if (f.steps.length < 3) { f.steps.push({ title: "", text: "" }); drawSteps(); } };
  const addB = () => { const v = $("#brgy-in").value.trim().replace(/^(brgy\.?|barangay)\s+/i, ""); if (v && !f.barangays.some(b => b.toLowerCase() === v.toLowerCase())) f.barangays.push(v); $("#brgy-in").value = ""; drawBrgys(); };
  $("#brgy-add").onclick = addB;
  $("#brgy-in").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); addB(); } };
  $("#clear").onclick = () => { Object.assign(f, { barangays: [], steps: [{ title: "", text: "" }] }); composer(); };
  $("#publish").onclick = publish;
  if (location.hash === "#new") setTimeout(() => $("#a-title").focus(), 50);
}
function drawChoices() {
  $("#kinds").innerHTML = KINDS.map(([k, l, ic]) => `<button type="button" class="chip ${f.kind === k ? "on" : ""}" data-k="${k}">${icon(ic)}${l}</button>`).join("");
  $("#levels").innerHTML = [["advisory", "Advisory"], ["high", "High · Prepare"]].map(([k, l]) => `<button type="button" class="chip ${k === "high" ? "solid" : ""} ${f.level === k ? "on" : ""}" data-l="${k}">${l}</button>`).join("");
  $$("#kinds [data-k]").forEach(b => b.onclick = () => { f.kind = b.dataset.k; if (f.kind === "local" && $("#a-src").value === "PAGASA") $("#a-src").value = "City DRRMO"; drawChoices(); preview(); });
  $$("#levels [data-l]").forEach(b => b.onclick = () => { f.level = b.dataset.l; drawChoices(); preview(); });
}
function drawSteps() {
  $("#steps").innerHTML = f.steps.map((s, i) => `<div style="display:grid;grid-template-columns:1fr 1.6fr auto;gap:8px">
    <input class="input sm" data-i="${i}" data-p="title" maxlength="60" placeholder="Step ${i + 1}" value="${esc(s.title)}">
    <input class="input sm" data-i="${i}" data-p="text" maxlength="160" placeholder="Short detail" value="${esc(s.text)}">
    <button class="btn sm quiet" data-rm="${i}" type="button" aria-label="Remove step">${icon("x")}</button></div>`).join("");
  $$("#steps input").forEach(inp => inp.oninput = () => { f.steps[+inp.dataset.i][inp.dataset.p] = inp.value; preview(); });
  $$("#steps [data-rm]").forEach(b => b.onclick = () => { f.steps.splice(+b.dataset.rm, 1); if (!f.steps.length) f.steps.push({ title: "", text: "" }); drawSteps(); preview(); });
  $("#addstep").hidden = f.steps.length >= 3;
}
function drawBrgys() {
  $("#brgys").innerHTML = f.barangays.length ? f.barangays.map((b, i) => `<span class="chip tag">Brgy. ${esc(b)}<button type="button" data-rb="${i}" aria-label="Remove">${icon("x")}</button></span>`).join("")
    : `<span class="pill green">Whole city</span>`;
  $$("#brgys [data-rb]").forEach(b => b.onclick = () => { f.barangays.splice(+b.dataset.rb, 1); drawBrgys(); });
  $("#brgy-list").innerHTML = suggestions.filter(s => !f.barangays.includes(s)).map(s => `<option value="${esc(s)}">`).join("");
  preview(); countReach();
}
function preview() {
  const title = $("#a-title").value.trim() || "Your alert title", sum = $("#a-sum").value.trim(), fil = $("#a-fil").value.trim();
  const steps = f.steps.filter(s => s.title.trim());
  $("#preview").innerHTML = `<div class="list-row" style="background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;align-items:flex-start">
    <span class="badge-ic">${icon(f.kind === "rain_flood" ? "rain" : "megaphone")}</span>
    <div class="stack" style="display:flex;flex-direction:column;gap:4px">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="font-weight:800">${esc(title)}</b>${pill(f.level === "high" ? "HIGH · PREPARE" : "ADVISORY", f.level === "high" ? "solid" : "amber")}
        ${$("#a-evac").checked ? pill("Evacuation order", "red", true) : ""}</div>
      ${sum ? `<small>${esc(sum)}</small>` : ""}${fil ? `<small><i>${esc(fil)}</i></small>` : ""}
      ${steps.length ? `<ol style="margin:4px 0 0 18px;padding:0;font-size:12.5px">${steps.map(s => `<li><b>${esc(s.title)}</b>${s.text ? " " + esc(s.text) : ""}</li>`).join("")}</ol>` : ""}
      <span class="link" style="font-size:11px">${esc($("#a-src").value || "Source")} · ${f.barangays.length ? "Brgy. " + esc(f.barangays.join(", ")) : "Batangas City"} · just now</span></div></div>`;
}
let reachTimer;
function countReach() {
  clearTimeout(reachTimer);
  reachTimer = setTimeout(async () => {
    try {
      const d = await A.api(`/api/admin/reach?kind=${f.kind}&barangays=${encodeURIComponent(f.barangays.join(","))}`);
      $("#reach").textContent = `${d.residents.toLocaleString()} signed up resident${d.residents === 1 ? "" : "s"} in ${f.barangays.length ? "these barangays" : "the city"} have this alert type turned on. Everyone opening the site sees it on the Alerts page.`;
    } catch { $("#reach").textContent = ""; }
  }, 300);
}
async function publish() {
  const btn = $("#publish"), msg = $("#pmsg");
  const body = { kind: f.kind, level: f.level, title: $("#a-title").value, summary: $("#a-sum").value, summary_fil: $("#a-fil").value,
    steps: f.steps.filter(s => s.title.trim()).map(s => `${s.title} | ${s.text}`), barangays: f.barangays,
    source: $("#a-src").value, hours: $("#a-hours").value, evac_order: $("#a-evac").checked };
  if (body.evac_order && !A.confirmTwice(btn, "Click again: publish evacuation order")) return;
  btn.disabled = true; msg.className = "msg"; msg.textContent = "Publishing…";
  try {
    const made = await A.api("/api/admin/alerts", { method: "POST", body });
    // SMS/email go out during the publish itself; say what happened
    const d = made.delivery || {};
    A.toast(d.error ? "Published. " + d.error
      : d.sent || d.failed ? `Published. SMS/email sent to ${d.sent}${d.failed ? `, ${d.failed} failed` : ""}.`
      : "Published. Residents can see it now.", 7000);
    Object.assign(f, { barangays: [], steps: [{ title: "", text: "" }] }); composer(); tab = "live"; load();
    return;
  } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
  finally { if (document.body.contains(btn)) btn.disabled = false; }
}

composer();
await load();
A.api("/api/admin/barangays").then(d => { suggestions = d.barangays; if (mayPost) drawBrgys(); }).catch(() => {});
setInterval(load, 30000);
})();
