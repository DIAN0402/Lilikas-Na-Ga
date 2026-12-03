/* Shared code for every admin page: staff session, API calls, the sidebar and top bar, icons and small helpers.
   Everything hangs off window.ADM so pages stay plain <script> files with no build step. */
(() => {
"use strict";
const CFG = window.LILIKAS_ADMIN_CONFIG || {};

// ---------------------------------------------------------------- storage (this site keeps its own keys)
const store = {
  get(k, d) { try { const v = localStorage.getItem("lilikas.admin." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("lilikas.admin." + k, JSON.stringify(v)); } catch { /* not remembered */ } },
  del(k) { try { localStorage.removeItem("lilikas.admin." + k); } catch { /* ignore */ } },
};
const qsApi = new URLSearchParams(location.search).get("api");
if (qsApi && /^https?:\/\//.test(qsApi)) store.set("api", qsApi.replace(/\/$/, ""));
const API_BASE = (store.get("api", null) || CFG.API_BASE || "").replace(/\/$/, "");

// ---------------------------------------------------------------- staff session
function session() {
  const s = store.get("session", null);
  if (!s) return null;
  if (s.expires && s.expires < Date.now()) { store.del("session"); return null; }
  return s;
}
function setSession(token, expiresIn, staff) { store.set("session", { token, expires: Date.now() + expiresIn * 1000, staff }); }
function me() { const s = session(); return s ? s.staff : null; }
function can(perm) { const s = me(); return !!s && (s.permissions || []).includes(perm); }
function toLogin() {
  const next = location.pathname.split("/").pop() || "index.html";
  location.replace("login.html" + (next && next !== "login.html" ? "?next=" + encodeURIComponent(next + location.hash) : ""));
}
async function logout() {
  try { await api("/api/staff/logout", { method: "POST", quiet401: true }); } catch { /* already signed out */ }
  store.del("session"); clearSaved(); location.replace("login.html");
}

// ---------------------------------------------------------------- API
class ApiError extends Error { constructor(msg, status, data) { super(msg); this.status = status; this.data = data; } }
// Saved answers (cache), like the resident site. The dashboard numbers, city risk, centers and feed are kept on this
// device for a day: whenever a copy exists it is shown AT ONCE and a fresh one loads in the background; pages that
// pass onUpdate(data) redraw when it arrives. Reports and staff lists hold personal data and are never kept.
// Any change (posting an alert, editing a center...) clears the saved copies, so the next look is fresh.
const SAVE_GET = /^\/api\/(admin\/(overview|city-risk|barangays|residents)|centers|feed)\b/;
const refreshing = new Set();
function savedAnswer(path) {
  if (!SAVE_GET.test(path)) return null;
  const s = store.get("saved:" + path, null);
  if (!s || Date.now() - s.at > 86400000) return null;
  return Array.isArray(s.data) ? Object.assign(s.data.slice(), { _saved: s.at }) : { ...s.data, _saved: s.at };
}
function saveAnswer(path, data) {
  if (!SAVE_GET.test(path) || !data || typeof data !== "object") return;
  try { if (JSON.stringify(data).length < 400000) store.set("saved:" + path, { at: Date.now(), data }); } catch { /* full */ }
}
function clearSaved() {
  try { Object.keys(localStorage).filter(k => k.startsWith("lilikas.admin.saved:")).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
}
async function api(path, opts = {}) {
  const { method = "GET", fresh } = opts;
  if (method === "GET" && !fresh) {
    const hit = savedAnswer(path);
    if (hit) {
      const before = JSON.stringify({ ...hit, _saved: undefined });
      if (!refreshing.has(path)) {
        refreshing.add(path);
        apiNetwork(path, { ...opts, fresh: true, timeout: Math.max(opts.timeout || 20000, 40000) })
          .then(d => { if (opts.onUpdate && JSON.stringify({ ...d, _saved: undefined }) !== before) { try { opts.onUpdate(d); } catch (e) { console.warn(e); } } })
          .catch(() => {}).finally(() => refreshing.delete(path));
      }
      return hit;
    }
  }
  return apiNetwork(path, opts);
}
async function apiNetwork(path, { method = "GET", body, timeout = 20000, quiet401 = false, fresh } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const s = session();
  if (s) headers["X-Staff-Token"] = s.token;
  const saved = method === "GET" && !fresh ? savedAnswer(path) : null;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), saved ? Math.min(timeout, 8000) : timeout);
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
  } catch {
    if (saved) return saved;
    throw new ApiError("Can't reach the Lilikas server. Check that the backend is running.", 0);
  } finally { clearTimeout(timer); }
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401 && s && !quiet401) { store.del("session"); clearSaved(); toLogin(); }
  if (!res.ok) {
    if (saved && res.status >= 500) return saved;
    throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data);
  }
  if (method === "GET") saveAnswer(path, data); else clearSaved();
  return data;
}
const apiUrl = p => API_BASE + p;

// ---------------------------------------------------------------- icons (Lucide style, same set as the resident site)
const P = {
  grid: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  map: '<path d="M14.1 5.6a2 2 0 0 0 1.8 0l3.7-1.9A1 1 0 0 1 21 4.6v12.8a1 1 0 0 1-.6.9l-4.5 2.3a2 2 0 0 1-1.8 0l-4.2-2.1a2 2 0 0 0-1.8 0l-3.7 1.9A1 1 0 0 1 3 19.4V6.6a1 1 0 0 1 .6-.9l4.5-2.3a2 2 0 0 1 1.8 0z"/><path d="M15 5.8v15M9 3.2v15"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
  down: '<path d="m6 9 6 6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', ext: '<path d="M7 17 17 7M8 7h9v9"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  alert: '<path d="m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  water: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7z"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2z"/>',
  wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2M17.5 8a2.5 2.5 0 1 1 2 4H2M9.8 4.4A2 2 0 1 1 11 8H2"/>',
  quake: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  fire: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3.3 1.6 1.5 2.8 2.5 2.8z"/>',
  home: '<path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  wifiOff: '<path d="M12 20h.01M8.5 16.4a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5c4-.4 8.1.9 11.3 3.8M16.9 11.3a10 10 0 0 1 2.2 1.7M5 13a10 10 0 0 1 5.2-2.8M2 2l20 20"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  rain: '<path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="M16 14v6M8 14v6M12 16v6"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  arrowL: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
};
function icon(name, cls = "") {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.info}</svg>`;
}
function hydrateIcons(root = document) { root.querySelectorAll("i[data-icon]").forEach(el => { el.outerHTML = icon(el.dataset.icon, el.className); }); }

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
function toast(msg, ms = 3500) {
  const el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); el.textContent = msg;
  document.body.appendChild(el); setTimeout(() => el.remove(), ms);
}
function fmtTime(iso, withDate) {
  if (!iso) return "";
  const opts = { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Manila" };
  if (withDate) Object.assign(opts, { day: "numeric", month: "short" });
  return new Date(iso).toLocaleString("en-US", opts);
}
function ago(iso) {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + (s < 7200 ? " hr ago" : " hrs ago");
  if (s < 172800) return "Yesterday";
  return fmtTime(iso, true);
}
function greeting() {
  const h = +new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Manila" });
  return h < 12 ? "Magandang umaga" : h < 18 ? "Magandang araw" : "Magandang gabi";
}
const pct = (n, d) => d ? Math.max(0, Math.min(100, Math.round(n / d * 100))) : 0;
const pill = (text, kind = "", dot = false) => `<span class="pill ${kind}">${dot ? "<i></i>" : ""}${esc(text)}</span>`;
const brgy = b => b ? (/^brgy\.?\s/i.test(b) ? b : "Brgy. " + b) : "Batangas City";

const REPORT_STATUS = {
  new: ["New", "red"], verified: ["Verified", "amber"], seen: ["Verified", "amber"], responding: ["Responding", ""],
  resolved: ["Resolved", "green"], false_alarm: ["False alarm", ""],
};
const REPORT_TYPE = { flood: ["Flood", "water"], landslide: ["Landslide", "mountain"], earthquake: ["Earthquake", "quake"],
  fire: ["Fire", "fire"], other: ["Other", "alert"] };
const WATER = { ankle: "ankle deep", knee: "knee deep", thigh: "thigh deep", waist: "waist deep", chest: "chest deep",
  over_head: "over the head", unknown: "depth not stated" };
function reportTitle(r) {
  const t = (REPORT_TYPE[r.report_type] || REPORT_TYPE.other)[0];
  return r.water_level ? `${t} · ${WATER[r.water_level] || r.water_level}` : t;
}
const reportIcon = r => (REPORT_TYPE[r.report_type] || REPORT_TYPE.other)[1];
const statusPill = s => { const [t, k] = REPORT_STATUS[s] || [s, ""]; return pill(t, k); };

// ---------------------------------------------------------------- page shell (sidebar + top bar)
const NAV = [
  ["index.html", "Overview", "grid"], ["reports.html", "Reports", "inbox"], ["alerts.html", "Alerts", "megaphone"],
  ["centers.html", "Hazard map & centers", "map"], ["guides.html", "Guide library", "book"],
  ["staff.html", "Residents & staff", "users"], ["settings.html", "Settings", "sliders"],
];
function renderShell(active) {
  const s = me() || { name: "Staff", role_label: "", initials: "?" };
  const side = $("#side"), top = $("#top");
  side.innerHTML = `
    <a class="logo" href="index.html"><img src="assets/img/lilikas-logo-stacked.svg" alt="Lilikas na ga?"></a>
    <nav class="nav" aria-label="Admin sections">${NAV.map(([href, label, ic]) => `<a href="${href}" class="${href === active ? "on" : ""}">
      ${icon(ic)}<span>${label}</span>${href === "reports.html" ? `<b class="count" id="nav-new" hidden></b>` : href === active ? `<i class="dot"></i>` : ""}</a>`).join("")}</nav>
    <div class="grow"></div>
    <div class="side-box"><div class="who">${icon("shield")}${esc(s.area ? "Brgy. " + s.area : "City DRRMO")}</div>
      <p>Staff only. Signed in as ${esc(s.role_label || "staff")}.</p>
      <button type="button" id="side-logout">${icon("logout")}Log out</button></div>`;
  top.innerHTML = `
    <form class="search" id="gsearch" role="search">${icon("search")}<input id="gq" placeholder="Search reports, barangays or alerts" aria-label="Search"></form>
    <div class="top-right">
      <span class="live" id="live"><i></i><span>Checking server…</span></span>
      <div class="profile"><button id="pbtn" aria-haspopup="true" aria-expanded="false"><span class="avatar">${esc(s.initials)}</span>
        <span><b>${esc(s.name)}</b><small>${esc(s.role_label)}</small></span>${icon("down")}</button>
        <div class="menu" id="pmenu" hidden><a href="settings.html">${icon("user")}My account</a><button id="logout">${icon("logout")}Log out</button></div></div>
    </div>`;
  $("#pbtn").onclick = e => { e.stopPropagation(); const m = $("#pmenu"); m.hidden = !m.hidden; $("#pbtn").setAttribute("aria-expanded", String(!m.hidden)); };
  document.onclick = () => { const m = $("#pmenu"); if (m) m.hidden = true; };
  $("#logout").onclick = logout;
  $("#side-logout").onclick = logout;
  $("#gsearch").onsubmit = e => { e.preventDefault(); const q = $("#gq").value.trim(); if (q) location.href = "reports.html?q=" + encodeURIComponent(q); };
  const q = new URLSearchParams(location.search).get("q"); if (q) $("#gq").value = q;
  $(".foot") && ($(".foot").innerHTML = `Lilikas na Ga? Admin console &nbsp;·&nbsp; Signed in as ${esc(s.name)} &nbsp;·&nbsp; Staff only`);
}
async function health() {
  const el = $("#live"); if (!el) return;
  try {
    const h = await api("/api/health", { timeout: 8000 });
    el.className = "live"; el.lastElementChild.textContent = "Server online" + (h.database === "postgresql" ? " · Neon" : "");
  } catch { el.className = "live down"; el.lastElementChild.textContent = "Server not reachable"; }
  try {
    const k = (await api("/api/admin/overview", { timeout: 8000 })).kpis, b = $("#nav-new");
    if (b) { b.hidden = !k.reports_new; b.textContent = k.reports_new; }
  } catch { /* the badge just stays hidden */ }
}

/** Every admin page starts with this: no staff session means the log-in page. */
async function start(active) {
  if (!session()) { toLogin(); return null; }
  renderShell(active);
  // The staff details saved at log-in are used at once; the server check runs in the background (a cold Vercel start
  // can take several seconds). An expired session still sends you to the log-in page as soon as the answer comes.
  const check = api("/api/staff/me").then(d => {
    const s = session(); if (!s) return;
    const changed = JSON.stringify(s.staff) !== JSON.stringify(d.staff);
    s.staff = d.staff; store.set("session", s);
    if (changed) { renderShell(active); hydrateIcons(); }
  }).catch(e => { if (e.status !== 401) toast(e.message); });
  if (!me()) await check;
  hydrateIcons();
  health(); setInterval(health, 30000);
  return me();
}

function modal(html) {
  const wrap = document.createElement("div"); wrap.className = "modal"; wrap.innerHTML = `<div class="card" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap) close(); });
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  $$("[data-close]", wrap).forEach(b => b.onclick = close);
  return { el: wrap.firstElementChild, close };
}
function confirmTwice(btn, label = "Click again to confirm") {
  if (btn.dataset.armed === "1") { btn.dataset.armed = ""; return true; }
  const old = btn.innerHTML; btn.dataset.armed = "1"; btn.textContent = label;
  setTimeout(() => { if (btn.dataset.armed === "1") { btn.dataset.armed = ""; btn.innerHTML = old; } }, 4000);
  return false;
}

window.ADM = { CFG, API_BASE, api, apiUrl, ApiError, store, session, setSession, me, can, logout, start,
  icon, hydrateIcons, $, $$, esc, toast, fmtTime, ago, greeting, pct, pill, brgy, statusPill, reportTitle, reportIcon,
  REPORT_STATUS, REPORT_TYPE, WATER, modal, confirmTwice };
})();
