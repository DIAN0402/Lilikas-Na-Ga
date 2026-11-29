/* Guide library: the verified steps Lilikas Assist and the Preparedness page pick from. Edits save to the database
   and reach Assist within about 30 seconds. */
(async () => {
"use strict";
const A = window.ADM, { $, $$, esc, icon, pill } = A;
const staff = await A.start("guides.html");
if (!staff) return;
const mayEdit = A.can("edit_guides");
const ST = { verified: ["Verified", "green"], due: ["Due for review", "amber"], draft: ["Draft", ""] };
let data = { guides: [], tags: [], topics: [] }, topic = "All", status = "";

$("#actions").innerHTML = mayEdit ? `<button class="btn primary" id="addg">${icon("plus")}Add guide</button>` : "";
if ($("#addg")) $("#addg").onclick = () => editor(null);
$("#status").onchange = () => { status = $("#status").value; render(); };

async function load() {
  try { data = await A.api("/api/admin/guides"); render(); }
  catch (e) { $("#gtable").innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}
function render() {
  const g = data.guides, n = s => g.filter(x => x.status === s).length, picks = g.reduce((t, x) => t + x.picks, 0);
  const top = g.slice().sort((a, b) => b.picks - a.picks)[0];
  $("#kpis").innerHTML = [
    ["shield", "green", "Verified guides", n("verified"), `${g.length} guides in the library`],
    ["clock", "amber", "Need review", n("due") + n("draft"), `${n("draft")} drafts, ${n("due")} older than ${data.review_days} days`],
    ["mic", "", "Shown by Assist", picks.toLocaleString(), picks && top ? `Most shown: ${top.headline.slice(0, 44)}${top.headline.length > 44 ? "…" : ""}` : "Since the server last started"],
  ].map(([ic, k, l, v, s]) => `<div class="card kpi row"><span class="badge-ic lg ${k}">${icon(ic)}</span><div><div class="top-row" style="gap:0">${esc(l)}</div>
    <div class="val">${esc(v)}</div><div class="kpi-note">${esc(s)}</div></div></div>`).join("");
  const topics = ["All", ...new Set(g.map(x => x.topic))];
  $("#topics").innerHTML = topics.map(t => `<button class="chip solid ${t === topic ? "on" : ""}" data-t="${esc(t)}">${esc(t)}</button>`).join("");
  $$("#topics [data-t]").forEach(b => b.onclick = () => { topic = b.dataset.t; render(); });
  const rows = g.filter(x => (topic === "All" || x.topic === topic) && (!status || x.status === status));
  $("#gtable").innerHTML = rows.length ? `<table class="table"><thead><tr><th>Guide</th><th>Topic</th><th>Source</th><th>Shown</th><th>Reviewed</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(x => `<tr class="${mayEdit ? "click" : ""}" data-id="${esc(x.id)}">
      <td style="max-width:420px"><span class="stack"><b>${esc(x.headline)}</b><small>${esc((x.details || [])[0] || "No details yet")}</small></span></td>
      <td>${pill(x.topic, "red")}</td>
      <td style="max-width:200px"><span class="stack"><small style="font-family:var(--ui);font-weight:600;color:var(--navy);font-size:13px">${esc(shortSource(x.source))}</small></span></td>
      <td>${x.picks}</td>
      <td class="time">${x.reviewed ? esc(x.reviewed) + (x.reviewed_by ? `<br>${esc(x.reviewed_by)}` : "") : "Not yet"}</td>
      <td>${pill(...ST[x.status], true)}</td>
      <td>${mayEdit ? `<button class="btn sm quiet" data-edit="${esc(x.id)}">${icon("pencil")}Edit</button>` : ""}</td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">No guides here.</p>`;
  $$("#gtable tr[data-id]").forEach(tr => { if (mayEdit) tr.onclick = () => editor(g.find(x => x.id === tr.dataset.id)); });
}
const shortSource = s => !s ? "Not set" : /^draft/i.test(s) ? "Draft, needs CDRRMO review" : s.length > 40 ? s.slice(0, 38) + "…" : s;

function editor(gd) {
  const isNew = !gd;
  gd = gd || { topic: "Flood", headline: "", details: [], tags: [], priority: 5, source: "", verified: false };
  const m = A.modal(`
    <div class="card-head"><h2 class="card-title">${isNew ? "Add a guide" : "Edit guide"}</h2><button class="btn sm quiet" data-close>${icon("x")}</button></div>
    <div class="row2"><label class="field"><span>Topic</span><input id="g-topic" list="g-topics" value="${esc(gd.topic)}">
      <datalist id="g-topics">${data.topics.map(t => `<option value="${esc(t)}">`).join("")}</datalist></label>
      <label class="field"><span>Priority (1 shows first)</span><input id="g-pri" type="number" min="1" max="9" value="${esc(gd.priority || 5)}"></label></div>
    <label class="field"><span>Headline residents see</span><input id="g-head" maxlength="140" value="${esc(gd.headline)}" placeholder="Turn off electricity at the main switch"></label>
    <label class="field"><span>Details, one per line</span><textarea id="g-det" rows="4">${esc((gd.details || []).join("\n"))}</textarea></label>
    <div class="field"><span>When Assist may show it</span><div class="chips" id="g-tags">${data.tags.map(t => `<label class="chip ${gd.tags.includes(t) ? "on" : ""}">
      <input type="checkbox" value="${esc(t)}" ${gd.tags.includes(t) ? "checked" : ""} hidden>${esc(t.replace(/_/g, " "))}</label>`).join("")}</div>
      <small class="muted serif">"always" means it can show in any situation. The others match the situation Assist finds (flood risk, heavy rain, a storm nearby and so on).</small></div>
    <label class="field"><span>Source</span><input id="g-src" maxlength="240" value="${esc(gd.source)}" placeholder="NDRRMC, PAGASA, PHIVOLCS or City DRRMO"></label>
    <label class="check"><input type="checkbox" id="g-ver" ${gd.verified ? "checked" : ""}> Verified by the City DRRMO (residents see a Verified label)</label>
    ${gd.reviewed ? `<span class="muted serif" style="font-size:13px">Last reviewed ${esc(gd.reviewed)}${gd.reviewed_by ? " by " + esc(gd.reviewed_by) : ""}</span>` : ""}
    <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
      ${isNew ? "<span></span>" : `<button class="btn quiet" id="g-del">${icon("trash")}Remove guide</button>`}
      <div class="actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="g-save">${icon("check")}Save</button></div></div>
    <span class="msg err" id="g-msg"></span>`);
  $$("#g-tags label", m.el).forEach(l => l.querySelector("input").onchange = e => l.classList.toggle("on", e.target.checked));
  $("#g-save", m.el).onclick = async () => {
    const body = { topic: $("#g-topic", m.el).value, priority: $("#g-pri", m.el).value, headline: $("#g-head", m.el).value,
      details: $("#g-det", m.el).value, tags: $$("#g-tags input:checked", m.el).map(i => i.value), source: $("#g-src", m.el).value,
      verified: $("#g-ver", m.el).checked };
    try {
      await A.api(isNew ? "/api/admin/guides" : "/api/admin/guides/" + encodeURIComponent(gd.id), { method: isNew ? "POST" : "PUT", body });
      m.close(); A.toast(isNew ? "Guide added" : "Guide saved"); load();
    } catch (e) { $("#g-msg", m.el).textContent = e.message; }
  };
  if (!isNew) $("#g-del", m.el).onclick = async () => {
    if (!A.confirmTwice($("#g-del", m.el), "Click again to remove")) return;
    try { await A.api("/api/admin/guides/" + encodeURIComponent(gd.id), { method: "DELETE" }); m.close(); A.toast("Guide removed"); load(); }
    catch (e) { $("#g-msg", m.el).textContent = e.message; }
  };
}

load();
})();
