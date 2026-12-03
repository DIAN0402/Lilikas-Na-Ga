/* Lilikas Assist: slide-in panel (desktop) / full screen (mobile).
   Figma: "Overview · Assist panel", "Overview · Assist sending report", and the six "Assist · ... · Mobile web" frames.

   What it does
   - Guides picked for the person's situation are shown on the Overview page ("Picked for you") and inside chat answers,
     so the panel itself no longer repeats them.
   - Turns a spoken or typed report ("Baha na po, hanggang tuhod") into a draft the person checks, with a 5-second
     cancellable countdown before sending.
   - With no signal, saves the report on this device and sends it when the connection comes back.
   - "Ask Lilikas": a chat (typed or spoken) that answers from this site's facts and the guide library, offers to send
     a report when someone describes a hazard, and points to 911 in an emergency. Spoken questions get a spoken answer; typed ones only if "Read answers aloud" is on.
   - The mic keeps listening until the person pauses for a few seconds or taps the mic again.
   Open it from any element with  data-assist-open . Pages can call  LilikasAssist.setLocation(lat, lon). */
(() => {
"use strict";
const { api, store, esc, icon } = LNG;

const TYPE_LABEL = { flood: "Flood", landslide: "Landslide", earthquake: "Earthquake", fire: "Fire", other: "Other" };
const LEVEL_LABEL = { ankle: "Ankle deep", knee: "Knee deep", thigh: "Thigh deep", waist: "Waist deep", chest: "Chest deep", over_head: "Over head", unknown: "Not sure" };
const EV_ICON = { flood: "waves", landslide: "mountain", rain: "rain", advisory: "bell", storm: "wind", quake: "quake", dark: "moon", report: "msg" };
const QUICK = [["Report flood", "report flood"], ["I need rescue", "I need rescue, trapped"], ["Road blocked", "road blocked by landslide"]];

const S = {
  open: false, view: "home", ctx: null, ctxState: "idle", wake: false, lang: "fil-PH",   // Filipino recogniser: also understands English and Taglish; falls back to en-PH where missing
  contacts: store.get("contacts", []), interim: "", draft: null, left: 5, paused: false, editing: null, err: null,
  sent: null, openCard: null, msg: null, queue: store.get("outbox", []),
  chat: [], chatBusy: false, micMode: "report",
};
const here = () => { const l = LNG.loc(); return { lat: l.lat, lon: l.lon, label: l.label }; };

// ---------------------------------------------------------------- styles
const css = `
.la{--mute:#cfb3b3;position:fixed;top:0;right:0;bottom:0;width:min(430px,100vw);z-index:5000;color:#f6e6e6;font-family:var(--ui);font-size:13px;
 background:radial-gradient(120% 55% at 50% 30%,#4a1216 0,#2a0e13 45%,#0e0709 100%);box-shadow:-14px 0 50px #0009;transform:translateX(105%);
 transition:transform .25s ease;display:flex;flex-direction:column}
.la.on{transform:none}.la *{box-sizing:border-box}
.la-scroll{overflow:auto;padding:18px 18px 28px;flex:1}
.la-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;gap:10px}
.la-title{font-size:15px;font-weight:800;display:flex;gap:8px;align-items:center;color:#fff}.la-title .ic{color:var(--coral-l)}
.la-x{width:32px;height:32px;border-radius:50%;border:1px solid #ffffff33;background:#ffffff0d;color:#fff;display:grid;place-items:center}
.la-card{border:1px solid #ffffff1f;background:#ffffff0b;border-radius:14px;padding:12px 14px;margin-bottom:12px}
.la-wake{display:flex;align-items:center;gap:10px}.la-wake b{display:block;font-size:12.5px;color:#fff}.la-wake small{color:var(--mute);font-size:11px;font-family:var(--serif)}.la-wake .tx{flex:1}
.la-dot{width:9px;height:9px;border-radius:50%;background:#777;flex:none}.la-dot.on{background:#ff4d4d;box-shadow:0 0 0 4px #ff4d4d33;animation:la-p 1.6s infinite}
@keyframes la-p{50%{box-shadow:0 0 0 8px #ff4d4d11}}
.la-voice{display:flex;align-items:center;gap:14px;padding:14px;background:linear-gradient(135deg,#5b1515,#3a0e0e);border-color:#ff5a5a44}
.la-mic{width:48px;height:48px;border-radius:50%;border:0;background:var(--red);color:#fff;display:grid;place-items:center;flex:none;box-shadow:0 0 0 6px #d32f2f33}
.la-mic .ic{width:22px;height:22px}.la-mic:disabled{opacity:.45;cursor:not-allowed}.la-mic.live{animation:la-p 1.2s infinite}
.la-voice b{font-size:14px;display:block;color:#fff}.la-voice small{color:var(--mute);font-size:11.5px;line-height:1.45;display:block;margin-top:2px;font-family:var(--serif)}
.la-type{display:flex;gap:6px;margin:2px 0 6px}.la-type input{flex:1;min-width:0;border-radius:10px;border:1px solid #ffffff2b;background:#00000040;color:#fff;padding:10px 12px}
.la-type input::placeholder{color:#cfb3b3aa}
.la-btn{border:1px solid #ffffff33;background:#ffffff12;color:#fff;border-radius:10px;padding:10px 14px;font-weight:700;display:inline-flex;gap:6px;align-items:center;justify-content:center}
.la-btn.red{background:var(--red);border-color:var(--red)}.la-btn.white{background:#fff;color:var(--red);border-color:#fff}.la-btn.block{width:100%}.la-btn:disabled{opacity:.5}
.la-fine{font-size:10.5px;color:var(--mute);line-height:1.5;margin:6px 2px;font-family:var(--serif)}.la-fine select{background:#00000040;color:#fff;border:1px solid #ffffff2b;border-radius:6px;padding:2px 4px}
.la-msg{background:#ffd9d933;border:1px solid #ff8a8a66;color:#ffe0e0;border-radius:10px;padding:9px 11px;margin:8px 0;font-size:12px}
.la-hr{border:0;border-top:1px solid #ffffff1a;margin:16px 0}
.la-tag{display:inline-flex;gap:6px;align-items:center;font-size:10.5px;font-weight:700;color:#ffb1a8;background:#d32f2f33;border:1px solid #ff5a5a55;border-radius:99px;padding:3px 10px}
.la-tag::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--coral-l)}
.la-h2{font-size:22px;font-weight:800;margin:10px 0 10px;color:#fff;line-height:1.2}
.la-chips{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}.la-chip{border:1px solid #ffffff2b;background:#ffffff10;border-radius:99px;padding:5px 11px;font-size:11.5px;color:#fff;font-weight:600}
button.la-chip:hover{background:#ffffff22}
.la-loc{font-size:11.5px;color:var(--mute);margin:0 0 10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.la-link{background:none;border:0;color:#ff8f84;font-weight:700;padding:0;text-decoration:underline}
.la-guide{display:flex;gap:11px;width:100%;text-align:left;background:#fff;color:var(--navy);border:0;border-radius:11px;padding:12px 13px;margin-bottom:9px}
.la-guide .n{width:22px;height:22px;border-radius:50%;background:var(--red);color:#fff;font-size:11px;font-weight:800;display:grid;place-items:center;flex:none;margin-top:1px}
.la-guide b{display:block;font-size:13.5px;line-height:1.35}.la-guide .lab{display:flex;gap:4px;align-items:center;font-size:11px;font-weight:700;margin-top:5px;color:var(--green)}.la-guide .lab.draft{color:var(--amber)}
.la-guide ul{margin:8px 0 0;padding-left:16px;font-size:12px;font-weight:500;color:#3d475a;line-height:1.5;font-family:var(--serif)}
.la-why{border:1px solid #ffffff1f;background:#ffffff0a;border-radius:12px;padding:11px 13px;margin:12px 0}.la-why summary{cursor:pointer;font-weight:700;font-size:12.5px;color:#fff;display:flex;gap:6px;align-items:center}
.la-why li{list-style:none;display:flex;gap:9px;align-items:center;margin:8px 0;font-size:12px}.la-why li .ic{color:var(--coral-l)}.la-why ul{padding:0;margin:8px 0 0}.la-why p{color:var(--mute);font-size:11px;line-height:1.5;margin:8px 0 0;font-family:var(--serif)}
.la-skel{color:var(--mute);padding:18px 0}
.la-ring{position:relative;width:70px;height:70px;flex:none}.la-ring svg{transform:rotate(-90deg)}.la-ring .num{position:absolute;inset:0;display:grid;place-items:center;font-size:28px;font-weight:800;color:#fff}
.la-send{display:flex;gap:16px;align-items:center;border:1px solid #ff5a5a55;background:linear-gradient(135deg,#5b1515,#2e0b0b);border-radius:16px;padding:16px;margin-bottom:12px}
.la-send b{font-size:16px;display:block;margin-bottom:4px;color:#fff}.la-send small{color:var(--mute);font-size:12px;line-height:1.45;font-family:var(--serif)}
.la-btns{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px}
.la-sec{font-size:12px;color:var(--mute);margin:14px 0 8px;font-weight:700}
.la-rows{background:#fff;color:var(--navy);border-radius:12px;padding:2px 14px}.la-row{display:grid;grid-template-columns:24px 1fr auto;gap:10px;align-items:center;padding:11px 0;border-top:1px solid #f3e4e4}.la-row:first-child{border-top:0}
.la-row>.ic{color:var(--red)}.la-row small{display:block;font-size:10.5px;color:var(--slate)}.la-row b{font-size:13.5px}.la-row b.miss{color:var(--amber)}.la-row .ed{background:none;border:0;color:var(--red);font-weight:700;font-size:12px}
.la-row select,.la-row input{width:100%;margin-top:4px;border:1px solid #d9dde6;border-radius:8px;padding:7px 8px;color:var(--navy)}
.la-quote{font-family:var(--serif);font-style:italic;color:var(--mute);font-size:12px;margin:12px 2px;line-height:1.5}
.la-911{display:flex;gap:8px;align-items:center;justify-content:center;border:0;background:#fff;color:var(--red);border-radius:12px;padding:13px 14px;font-weight:800;text-decoration:none;margin-top:12px}
.la-911.big{background:var(--red);color:#fff;font-size:15px}
.la-listen{text-align:center;padding:16px 6px}.la-orb{width:150px;height:150px;margin:6px auto 18px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle,#d32f2f55 0,#d32f2f22 45%,transparent 70%)}
.la-orb .la-mic{width:72px;height:72px}.la-listen h2{font-size:24px;margin:0 0 6px;color:#fff}.la-listen p{font-family:var(--serif);color:var(--mute);margin:0 0 14px}
.la-wave{display:flex;gap:3px;justify-content:center;align-items:center;height:34px;margin:6px 0 16px}.la-wave i{width:3px;border-radius:2px;background:var(--coral-l);animation:la-w 1s ease-in-out infinite}
@keyframes la-w{0%,100%{height:6px}50%{height:30px}}
.la-heard{text-align:left;border:1px solid #ffffff1f;background:#ffffff0b;border-radius:12px;padding:12px 14px;min-height:70px}.la-heard small{color:var(--coral-l);font-weight:700;font-size:11px}
.la-heard p{font-family:var(--serif);font-style:italic;color:#fff;margin:4px 0 0;font-size:14px}
.la-ok{display:flex;gap:12px;align-items:center;border:1px solid #2f8f73;background:#123d32aa;border-radius:14px;padding:12px 14px;margin-bottom:12px}
.la-ok .b{width:32px;height:32px;border-radius:50%;background:#2fa27e;display:grid;place-items:center;flex:none;color:#fff}.la-ok b{display:block;color:#fff}.la-ok small{color:#c4e6da;font-family:var(--serif)}
.la-wait{display:flex;gap:12px;align-items:center;border:1px solid #f6c45388;background:#3a2a0bcc;border-radius:14px;padding:12px 14px;margin-bottom:10px}
.la-wait .b{width:32px;height:32px;border-radius:50%;background:var(--yellow);display:grid;place-items:center;flex:none;color:#3a2a0b}.la-wait b{display:block;color:#fff}.la-wait small{color:#f3e2b5;font-family:var(--serif)}
.la-queued{display:flex;justify-content:space-between;align-items:center;border:1px solid #ffffff1f;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:12px}
.la-feat{display:flex;gap:10px;align-items:center;padding:9px 0;font-size:12.5px;font-weight:600;color:#fff}.la-feat .ic{color:var(--coral-l)}
.la-short{display:grid;grid-template-columns:1fr 1fr;gap:10px}.la-short div{border:1px solid #ffffff1f;background:#ffffff0b;border-radius:12px;padding:11px 12px}.la-short b{color:#fff;display:block}.la-short small{color:var(--mute);font-family:var(--serif)}
.la-con{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:7px 0;border-top:1px solid #ffffff14;font-size:12px}
.la-add{display:flex;gap:6px;margin-top:8px}.la-add input{min-width:0;flex:1;border-radius:8px;border:1px solid #ffffff2b;background:#00000040;color:#fff;padding:7px 9px}
.la-tr{border:1px solid #2fa27e66;background:#123d3255;border-radius:12px;padding:11px 13px;margin:10px 0}.la-tr small{display:flex;gap:6px;align-items:center;color:#8fe0c2;font-weight:800;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em}
.la-tr p{margin:5px 0 0;color:#fff;font-size:14px;line-height:1.45}.la-tr.off{border-color:#f6c45355;background:#3a2a0b55}.la-tr.off small{color:var(--yellow)}.la-tr.off p{font-size:12px;color:#f3e2b5;font-family:var(--serif)}
.la-spin{width:16px;height:16px;border-radius:50%;border:2px solid #ffffff33;border-top-color:var(--coral-l);animation:la-s 0.8s linear infinite;display:inline-block;vertical-align:-3px}
@keyframes la-s{to{transform:rotate(360deg)}}
.la-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.la-foot{padding:10px 18px 14px;border-top:1px solid #ffffff14;background:#0e0709}
.la-backdrop{position:fixed;inset:0;background:#0e070955;z-index:4999;display:none}.la-backdrop.on{display:block}
.la-ask{border:1px solid #ff5a5a44;background:linear-gradient(135deg,#4a1216,#2a0e13);border-radius:16px;padding:14px;margin-bottom:12px}
.la-ask b{color:#fff;font-size:14px;display:block}.la-ask small{color:var(--mute);font-family:var(--serif);font-size:11.5px;display:block;margin:2px 0 10px}
.la-ask .la-type{margin:0}.la-mini{width:40px;height:40px;border-radius:10px;border:0;background:#ffffff1a;color:#fff;display:grid;place-items:center;flex:none}
.la-mini.live{background:var(--red);animation:la-p 1.2s infinite}.la-mini .ic{width:18px;height:18px}
.la-sugg{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.la-chat{display:flex;flex-direction:column;gap:10px;padding-bottom:8px}
.la-b{max-width:88%;border-radius:14px;padding:10px 12px;font-size:13.5px;line-height:1.5;white-space:pre-wrap}
.la-b.me{align-self:flex-end;background:var(--red);color:#fff;border-bottom-right-radius:4px}
.la-brow{display:flex;align-items:flex-end;gap:8px;align-self:flex-start;max-width:100%}.la-brow .la-b{max-width:calc(100% - 54px)}
.la-say{width:46px;height:46px;border-radius:50%;border:0;flex:none;display:grid;place-items:center;background:#fff;color:var(--red);box-shadow:0 3px 10px #0006;cursor:pointer;transition:transform .15s}
.la-say:hover{transform:scale(1.06)}.la-say:focus-visible{outline:3px solid var(--coral-l);outline-offset:2px}.la-say .ic{width:22px;height:22px}
.la-say.playing{background:var(--red);color:#fff;animation:la-p 1.2s infinite}.la-say.paused{background:var(--coral-l);color:#fff}.la-say.loading{background:#ffffff26}
.la-b.bot{align-self:flex-start;background:#ffffff12;border:1px solid #ffffff1f;color:#fff;border-bottom-left-radius:4px}
.la-b.bot .src{display:block;margin-top:6px;font-size:10.5px;color:var(--mute);font-family:var(--serif);white-space:normal}
.la-bx{align-self:stretch}.la-bx .la-guide{margin-bottom:6px}
.la-compose{position:sticky;bottom:-28px;background:linear-gradient(180deg,transparent,#0e0709 30%);padding:12px 0 6px;display:flex;gap:6px;align-items:center}
.la-compose input{flex:1;min-width:0;border-radius:10px;border:1px solid #ffffff2b;background:#00000066;color:#fff;padding:11px 12px}
.la-typing{align-self:flex-start;color:var(--mute);font-size:12px;display:flex;gap:8px;align-items:center}
@media(max-width:900px){.la{width:100vw}}
@media(prefers-reduced-motion:reduce){.la{transition:none}.la-dot.on,.la-mic.live,.la-wave i{animation:none}}`;
const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

// ---------------------------------------------------------------- shell
const root = document.createElement("aside");
root.className = "la"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Lilikas Assist");
root.innerHTML = `<div class="la-scroll" id="la-body"></div><div class="la-foot" id="la-foot" hidden></div><div class="la-sr" aria-live="polite" id="la-live"></div>`;
const backdrop = document.createElement("div"); backdrop.className = "la-backdrop";
const mount = () => document.body.append(backdrop, root);
document.body ? mount() : document.addEventListener("DOMContentLoaded", mount);
const $ = s => root.querySelector(s);
// the voice-language note sits at the very bottom of the panel on the home and chat screens
function updateFoot() {
  const f = $("#la-foot"); if (!f) return;
  const show = S.view === "home" || S.view === "chat";
  f.hidden = !show; if (!show) return;
  f.innerHTML = FOOT(!!SR || CAN_RECORD);
}
const body = () => { updateFoot(); return $("#la-body"); };
const say = t => { const l = $("#la-live"); if (l) l.textContent = t; };
const head = (act = "close", back) => `<div class="la-head">${back ? `<button class="la-x" data-act="${back}" aria-label="Back">${icon("arrowL")}</button>` : ""}
  <div class="la-title">${icon("sparkle")} Lilikas Assist</div><button class="la-x" data-act="${act}" aria-label="Close">${icon("x")}</button></div>`;
const call911 = (big, text = "Life in danger? Call 911 now.") => `<a class="la-911 ${big ? "big" : ""}" href="tel:911">${icon("phone")} ${text}</a>`;

const FOOT = supported => `<p class="la-fine" style="margin:0">${supported ? "Lilikas understands and answers in Filipino, English or Taglish automatically. Voice uses your browser’s speech service; in Chrome and Edge the audio may be processed by Google or Microsoft." : "Voice is not supported in this browser. Type instead; Lilikas understands Filipino, English and Taglish."}</p>`;
// ---------------------------------------------------------------- situation + guides
let ctxSeq = 0;
async function loadCtx(silent) {
  const seq = ++ctxSeq, p = here();
  if (!silent) { S.ctxState = "loading"; renderCtx(); }
  try {
    const d = await api(`/api/assist/context?lat=${p.lat}&lon=${p.lon}`, { timeout: 30000 });
    if (seq !== ctxSeq) return; S.ctx = d; S.ctxState = "ready";
    cacheGuides();
  } catch { if (seq !== ctxSeq) return; if (!silent || !S.ctx) S.ctxState = "error"; }
  renderCtx();
}
// keep the full guide library on this device, so "Do this now" still works with no signal
async function cacheGuides() {
  if (Date.now() - store.get("guidesAt", 0) < 6 * 3600e3) return;
  try { const d = await api("/api/assist/guides"); store.set("guides", d.guides); store.set("guidesAt", Date.now()); } catch { /* try later */ }
}
const TOPICS = { flood: ["Flood", "Evacuation", "Power outage"], landslide: ["Landslide", "Evacuation"], earthquake: ["Earthquake"], fire: ["Be ready"], other: ["Be ready"] };
function offlineGuides(type) {
  const all = store.get("guides", []), want = TOPICS[type] || TOPICS.other;
  return want.flatMap(t => all.filter(g => g.topic === t && !/{center}/.test(g.headline))).slice(0, 3);
}

function guideCard(g, i, open) {
  return `<button class="la-guide" data-act="card" data-id="${esc(g.id)}" aria-expanded="${open}"><span class="n">${i + 1}</span><span><b>${esc(g.headline)}</b>
    <span class="lab ${g.verified ? "" : "draft"}">${icon(g.verified ? "shield" : "info")} ${g.verified ? "Verified guide" : "Draft guide, awaiting CDRRMO review"} · ${esc(g.topic)}</span>
    ${open && g.details ? `<ul>${g.details.map(d => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}</span></button>`;
}
function whyBox(evidence) {
  return `<details class="la-why"><summary>${icon("sparkle")} Why these instructions?</summary>
    <ul>${evidence.length ? evidence.map(e => `<li>${icon(EV_ICON[e.kind] || "info")}${esc(e.text)}</li>`).join("") : "<li>No special hazard is detected for your location right now.</li>"}</ul>
    <p>Assist picks from a fixed set of guides; it does not write new steps or issue orders.</p></details>`;
}
function renderCtx() {
  const el = $("#la-ctx"); if (!el) return;
  if (S.ctxState === "loading" && !S.ctx) { el.innerHTML = `<div class="la-skel">Checking your area…</div>`; return; }
  if (S.ctxState === "error" && !S.ctx) {
    const g = offlineGuides("flood");
    el.innerHTML = `<div class="la-msg">Could not load tips for your area. <button class="la-link" data-act="retry">Try again</button></div>
      ${g.length ? `<span class="la-tag">Saved on this device</span><h2 class="la-h2">Be ready</h2>${g.map((x, i) => guideCard(x, i, false)).join("")}` : ""}${call911(false)}`;
    return;
  }
  const c = S.ctx; if (!c) return;
  const hasEv = c.evidence.length > 0;
  el.innerHTML = `<span class="la-tag">${hasEv ? "Picked for your situation" : "General preparedness"}</span>
    <h2 class="la-h2">${hasEv ? "Do this now" : "Be ready"}</h2>
    <div class="la-chips">${c.chips.map(x => `<span class="la-chip">${esc(x)}</span>`).join("")}</div>
    ${c.guides.map((g, i) => guideCard(g, i, S.openCard === g.id)).join("")}
    ${whyBox(c.evidence)}
    <button class="la-link" data-act="all" data-topic="${esc(c.topic || "")}">${c.topic ? `See all ${esc(c.topic.toLowerCase())} guides →` : "See all guides →"}</button>`;
}

// ---------------------------------------------------------------- home
function renderHome() {
  S.view = "home"; clearInterval(cdTimer);
  const supported = !!SR || CAN_RECORD, notice = S.msg; S.msg = null;
  body().innerHTML = `${head()}
  ${S.queue.length ? `<div class="la-queued"><span>${icon("wifiOff")} ${S.queue.length} report${S.queue.length > 1 ? "s" : ""} waiting for signal</span><button class="la-link" data-act="flush">Try again</button></div>` : ""}
  <div class="la-card la-wake"><span class="la-dot ${S.wake ? "on" : ""}" id="la-dot"></span>
    <div class="tx"><b>Listening for “Hey Lilikas”</b><small id="la-wake-sub">${supported ? (S.wake ? "Only while this tab is open" : "Off. Turn on to use your voice hands-free") : "Not supported in this browser"}</small></div>
    <label class="switch"><input type="checkbox" id="la-wake" ${S.wake ? "checked" : ""} ${supported ? "" : "disabled"} aria-label="Listen for Hey Lilikas"><i></i></label></div>
  <div class="la-ask"><b>${icon("msg")} Ask Lilikas</b><small>Ask about floods, typhoons, your evacuation center or what to prepare. Type or talk.</small>
    <form class="la-type" id="la-askform"><input id="la-q" maxlength="500" placeholder="Halimbawa: Ano ang dapat kong ihanda?" aria-label="Ask Lilikas">
      <button type="button" class="la-mini" data-act="chatmic" ${supported ? "" : "disabled"} aria-label="Ask by voice">${icon("mic")}</button><button class="la-btn red">Ask</button></form>
    ${S.chat.length ? `<button class="la-link" data-act="chat" style="margin-top:8px">Continue your chat (${S.chat.filter(m => m.role === "user").length}) →</button>` : ""}</div>
  <div class="la-card la-voice"><button class="la-mic" data-act="mic" ${supported ? "" : "disabled"} aria-label="Report by voice">${icon("mic")}</button>
    <div><b>Report by voice</b><small>Say “Hey Lilikas, report flood” or tap the mic. We ask before sending.</small></div></div>
  ${notice ? `<div class="la-msg">${esc(notice)}</div>` : ""}
  <form class="la-type" id="la-form"><input id="la-text" maxlength="500" placeholder="Or type what is happening (Filipino or English)" aria-label="Type your report"><button class="la-btn red">Report</button></form>

  <hr class="la-hr">
  <details class="la-why" id="la-contacts"><summary>${icon("users")} Family contacts (${S.contacts.length})</summary>
    <p>Saved only on this device. After you send a report, you get a button to text each person.</p>
    ${S.contacts.map((c, i) => `<div class="la-con"><span>${esc(c.name)} · ${esc(c.phone)}</span><button class="la-link" data-act="delcon" data-i="${i}">Remove</button></div>`).join("")}
    <form class="la-add" id="la-conform"><input id="la-cn" placeholder="Name" maxlength="40" aria-label="Contact name"><input id="la-cp" placeholder="Mobile number" maxlength="20" inputmode="tel" aria-label="Contact number"><button class="la-btn">Add</button></form></details>`;
}

async function showGuides(topic) {
  S.view = "guides";
  body().innerHTML = `${head("close", "home")}<div class="la-skel">Loading guides…</div>`;
  try {
    const p = here();
    const d = await api(`/api/assist/guides?lat=${p.lat}&lon=${p.lon}` + (topic ? `&topic=${encodeURIComponent(topic)}` : ""));
    if (S.view !== "guides") return;
    body().innerHTML = `${head("close", "home")}<h2 class="la-h2">${topic ? esc(topic) + " guides" : "All guides"}</h2>
      <div class="la-chips"><button class="la-chip" data-act="all" data-topic="">All</button>${d.topics.map(t => `<button class="la-chip" data-act="all" data-topic="${esc(t)}">${esc(t)}</button>`).join("")}</div>
      ${d.guides.map((g, i) => guideCard(g, i, true)).join("") || '<p class="la-fine">No guides for this topic.</p>'}
      <p class="la-fine">Always follow instructions from local officials.</p>`;
  } catch { if (S.view === "guides") body().insertAdjacentHTML("beforeend", `<div class="la-msg">Could not load guides.</div>`); }
}

// ---------------------------------------------------------------- voice setup (first time only)
function renderSetup(then) {
  S.view = "setup";
  body().innerHTML = `${head("close", "home")}
    <div class="la-mic" style="margin:6px 0 16px">${icon("mic")}</div>
    <h2 class="la-h2" style="font-size:26px">Report by voice, hands free.</h2>
    <p class="la-fine" style="font-size:13px">Say “Hey Lilikas” while the site is open and tell us what is happening. We always ask before anything is sent.</p>
    <div class="la-card"><div class="la-feat">${icon("grid")} Works while the site is open</div><div class="la-feat">${icon("lock")} Listening stays in your browser</div><div class="la-feat">${icon("wifiOff")} No signal? We send it later</div></div>
    <div class="la-sec">Add a shortcut</div>
    <div class="la-short"><div><b>iPhone</b><small>Shortcuts app: “Hey Siri, Lilikas report” → open this site</small></div><div><b>Android</b><small>Browser menu → Add to Home screen</small></div></div>
    <div style="height:18px"></div>
    <button class="la-btn red block" data-act="setup-ok" style="padding:13px">${icon("mic")} Turn on microphone</button>
    <p class="la-fine" style="text-align:center">Your browser will ask first · <button class="la-link" data-act="home">Maybe later</button></p>`;
  S.afterSetup = then;
}
function needSetup(then) { if (store.get("voiceSetup", false)) return then(); renderSetup(then); }

// ---------------------------------------------------------------- voice
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const NO_RESTART_UA = /^((?!chrome|chromium|crios|edg|android).)*safari/i.test(navigator.userAgent);
let filUnsupported = store.get("filRecUnsupported", false);
// the language the browser listens in; Filipino falls back to English (Philippines) where the browser has no Filipino
const recLang = () => (S.lang === "fil-PH" && filUnsupported) ? "en-PH" : S.lang;
let wakeRec = null, capRec = null, wakeFails = 0, busy = false, wakeRestart = false;
// "Hey Lilikas" as browsers often write it: "hey lilikas", "hi lili kas", "lilicas", "lily cas", or just "lilikas"
// "Lilikas" as browsers tend to spell it: lilikas, lilicas, lily cuss, lee lee kas, lili kas, lilika, lilykaz ...
const WAKE_RE = /\b(?:(?:hey|hi|hay|hei|ei|ey|ay|ok|okay|uy)\s+)?l+(?:i|ee|e|y)+\s?l+(?:i|ee|e|y)+\s?(?:k|c|q|g)+\s?(?:a|u|o|e)?(?:s+|z|h)?\b[,.\s]*(.*)$/;
const norm = t => t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
function voiceError(code) {
  return { "not-allowed": "The microphone is blocked. Allow it in your browser settings, or type your report.",
    "service-not-allowed": NO_RESTART_UA ? "Safari needs Dictation turned on for voice: System Settings › Keyboard › Dictation, then allow Speech Recognition for Safari. Or open the site in Chrome, or type instead."
      : "This browser does not allow speech recognition. Open the site in Chrome or Edge, or type instead.",
    "no-speech": "I did not hear anything. Tap the mic and try again, or type your report.",
    "audio-capture": "No microphone was found. Type your report instead.",
    "network": "Speech recognition needs internet. Type your report instead; it will be saved if you have no signal.",
    "language-not-supported": "That voice language is not supported here. Try English or type your report." }[code] || (/\s/.test(code || "") ? code.charAt(0).toUpperCase() + code.slice(1) + ". You can type instead." : "Voice did not work. Type your report instead.");
}
function setWake(on) {
  S.wake = !!on && !!SR; store.set("wake", S.wake);
  const dot = $("#la-dot"), sub = $("#la-wake-sub"), box = $("#la-wake");
  if (dot) dot.classList.toggle("on", S.wake);
  if (sub) sub.textContent = S.wake ? "Only while this tab is open" : "Off. Turn on to use your voice hands-free";
  if (box) box.checked = S.wake;
  wakeRestart = false;
  if (!S.wake) return stopWake();
  // Ask for the microphone first, while we still have the person's tap: Chrome only shows its "Allow microphone?"
  // prompt after a click, and background listening never gets one, so without this it silently hears nothing.
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return startWake();
  if (sub) sub.textContent = "Allow the microphone in your browser to start listening…";
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(stream => { stream.getTracks().forEach(t => t.stop()); if (S.wake) startWake(); })
    .catch(() => { S.msg = voiceError("not-allowed"); setWake(false); if (S.view === "home" && S.open) renderHome(); });
}
function startWake() {
  if (!SR || wakeRec || busy || !S.wake) return;
  const r = new SR(); r.lang = recLang(); r.continuous = true; r.interimResults = true; r.maxAlternatives = 3;
  let fired = false, wait = null, rest = "";
  const fire = () => { if (fired) return; fired = true; clearTimeout(wait); wakeFails = 0; try { r.stop(); } catch {} wakeHeard(rest); };
  const started = Date.now();
  const status = t => { const el = $("#la-wake-sub"); if (el && S.wake) el.textContent = t; };
  r.onstart = () => status("Listening… say “Hey Lilikas”");
  r.onresult = e => {
    const last = e.results[e.results.length - 1];
    if (last) status(`Heard: “${last[0].transcript.trim().slice(-48)}”`);   // shows what the browser hears, so misses are easy to spot
    for (let i = e.resultIndex; i < e.results.length; i++) {
      // check every guess the browser offers; the name is often misspelled in the first one
      let m = null;
      for (let a = 0; a < e.results[i].length && !m; a++) m = norm(e.results[i][a].transcript).match(WAKE_RE);
      if (!m || fired) continue;
      rest = m[1] || "";
      // finished sentence: act now. Still talking: wait a moment so "Hey Lilikas, report flood …" is not cut off
      if (e.results[i].isFinal) return fire();
      clearTimeout(wait); wait = setTimeout(fire, 1600);
    }
  };
  r.onerror = e => {
    if (e.error !== "no-speech" && e.error !== "aborted") status(`Microphone problem: ${e.error}`);
    if (!["not-allowed", "service-not-allowed", "network"].includes(e.error)) return;
    // a restart the browser refused (Safari needs a tap each time): stop quietly instead of showing an error
    if (wakeRestart && e.error !== "network") { const auto = wakeRestart === "auto"; stopWake(); S.wake = false; if (!auto) store.set("wake", false); if (auto) { if (S.view === "home" && S.open) renderHome(); return; } if (S.view === "home") { S.msg = "“Hey Lilikas” stopped after a pause in this browser. Tap the mic to talk, or use Chrome for hands-free listening."; renderHome(); } return; }
    S.msg = voiceError(e.error); setWake(false); if (S.view === "home") renderHome();
  };
  // Browsers end a listening session after a few seconds of silence; keep restarting it for as long as the switch
  // is on. Only sessions that fail straight away count as failures, and after many in a row the switch turns off.
  r.onend = () => {
    wakeRec = null; clearTimeout(wait);
    if (!S.wake || busy || fired) return;
    wakeFails = Date.now() - started < 1500 ? wakeFails + 1 : 0;
    if (wakeFails >= 12) { wakeFails = 0; S.msg = "“Hey Lilikas” stopped because this browser keeps closing the microphone. Tap the mic to talk instead."; setWake(false); if (S.view === "home" && S.open) renderHome(); return; }
    setTimeout(() => { wakeRestart = true; startWake(); }, 300);
  };
  try { r.start(); wakeRec = r; } catch { wakeRec = null; }
}
function stopWake() { const r = wakeRec; wakeRec = null; if (r) { r.onend = null; try { r.stop(); } catch {} } }
const REPORT_RE = /\b(report|i-?report|ireport|mag-?report|rescue|saklolo|baha|flood|landslide|guho|sunog|fire)\b/;
function wakeHeard(rest) {
  open(); rest = rest.replace(/^(?:please|po)\b\s*/, "").trim();
  if (rest.length <= 3) return listen("chat");
  if (REPORT_RE.test(rest.toLowerCase())) return reportFrom("Hey Lilikas, " + rest);
  sendChat(rest, true);
}
// Keep listening while the person talks: stop only after a pause, when they tap the mic, or after a minute.
// Browsers end a recognition session on their own after short silences, so it is restarted until one of those happens.
const SILENCE_MS = 2800, FIRST_MS = 9000, MAX_MS = 60000;
let capStop = null, capKill = null;
const FATAL = ["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported", "network"];
// Safari keeps a continuous session open by itself and refuses restarts without a tap, so it is never restarted
const NO_RESTART = /^((?!chrome|chromium|crios|edg|android).)*safari/i.test(navigator.userAgent);
function capture() {
  return new Promise((resolve, reject) => {
    let final = "", interim = "", err = "", done = false, timer = null;
    const started = Date.now();
    const show = () => { S.interim = (final + " " + interim).trim(); const p = $("#la-interim"); if (p) p.textContent = S.interim ? `“${S.interim}”` : "…"; };
    const end = () => { done = true; clearTimeout(timer); clearTimeout(maxTimer); capStop = capKill = null; const r = capRec; capRec = null; if (r) { r.onend = null; try { r.stop(); } catch {} } };
    const finish = () => { if (done) return; end(); const t = (final + " " + interim).replace(/\s+/g, " ").trim(); t ? resolve(t) : reject(new Error(err || "no-speech")); };
    const arm = ms => { clearTimeout(timer); timer = setTimeout(finish, ms); };
    capStop = finish;
    capKill = () => { if (!done) end(); };
    let rounds = 0;
    const begin = () => {
      const first = rounds++ === 0;
      const r = new SR(); capRec = r; r.lang = recLang(); r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
      r.onresult = e => {
        interim = "";
        for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t + " "; else interim += t; }
        show(); arm(SILENCE_MS);
      };
      r.onerror = e => {
        if (e.error === "no-speech" || e.error === "aborted") return;
        // this browser cannot recognise Filipino: listen again in English (Philippines), which also catches Taglish
        if (first && !final && r.lang !== "en-PH" && ["language-not-supported", "service-not-allowed", "bad-grammar"].includes(e.error)) {
          filUnsupported = true; store.set("filRecUnsupported", true); r.onend = null;
          const p = $("#la-interim"); if (p) p.textContent = "Filipino voice typing is not available in this browser, listening in English…";
          setTimeout(() => { if (!done) begin(); }, 250); return;
        }
        // Safari (and some browsers) refuse a restart that was not started by a tap: that is not a real failure,
        // it only means this listening session is over, so keep what was heard
        if (!first && (e.error === "service-not-allowed" || e.error === "not-allowed")) { finish(); return; }
        err = e.error; if (FATAL.includes(e.error)) finish();
      };
      r.onend = () => {                       // the browser stopped by itself: keep what was heard and listen again
        if (done) return;
        if (interim) { final += interim + " "; interim = ""; }
        if (!NO_RESTART && Date.now() - started < MAX_MS && !FATAL.includes(err)) { try { begin(); } catch { finish(); } } else finish();
      };
      try { r.start(); } catch (e) { if (first && !final) { end(); reject(e); } else finish(); }
    };
    const maxTimer = setTimeout(finish, MAX_MS);
    arm(FIRST_MS); begin();
  });
}

// ---- recorded voice → Whisper on the server (best for Tagalog / Taglish, works in every browser)
// Records until the person pauses (about 3 s of quiet after talking), they tap the mic, or a minute passes.
const CAN_RECORD = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
let recStop = null, recKill = null, serverSttOff = false;
function captureRecorded() {
  return new Promise(async (resolve, reject) => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { return reject(new Error(e && e.name === "NotAllowedError" ? "not-allowed" : "audio-capture")); }
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const mime = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    let rec;
    try { rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
    catch { stream.getTracks().forEach(t => t.stop()); return reject(new Error("audio-capture")); }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = AC ? new AC() : null, an = ctx ? ctx.createAnalyser() : null;
    if (ctx) { an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an); }
    const buf = new Uint8Array(1024);
    const started = Date.now();
    let heard = !ctx, lastLoud = Date.now(), done = false, cancelled = false, floor = 0.008;
    const el = () => $("#la-interim");
    const cleanup = () => { clearInterval(tick); stream.getTracks().forEach(t => t.stop()); try { ctx && ctx.close(); } catch { /* closed */ } recStop = recKill = null; };
    const stop = () => { if (done) return; done = true; try { rec.stop(); } catch { cleanup(); reject(new Error("no-speech")); } };
    recStop = () => { heard = heard || chunks.length > 0; stop(); };
    recKill = () => { cancelled = true; stop(); };
    const tick = setInterval(() => {
      const t = Date.now() - started;
      if (t > MAX_MS) return stop();
      if (!an) return;
      an.getByteTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; sum += x * x; }
      const rms = Math.sqrt(sum / buf.length);
      if (t < 350) { floor = Math.max(floor, rms); return; }                 // room noise in the first moment
      floor = floor * 0.995 + Math.min(rms, floor * 1.5) * 0.005;           // follow slow changes in room noise
      if (rms > Math.max(0.025, floor * 2.5)) {
        lastLoud = Date.now();
        if (!heard) { heard = true; const p = el(); if (p) p.textContent = "Recording… the words appear when you pause"; }
      }
      if (heard && Date.now() - lastLoud > SILENCE_MS) stop();
      else if (!heard && t > FIRST_MS) stop();
    }, 100);
    rec.onstop = async () => {
      cleanup();
      if (cancelled) return;
      if (!heard || !chunks.length) return reject(new Error("no-speech"));
      const p = el(); if (p) p.textContent = "Writing down what you said…";
      const fd = new FormData(); fd.append("audio", new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }), "speech");
      try {
        const res = await fetch(LNG.apiUrl("/api/assist/transcribe"), { method: "POST", body: fd });
        const d = await res.json().catch(() => ({}));
        if (res.status === 503) { serverSttOff = true; return reject(new Error("server-off")); }
        if (!res.ok) return reject(new Error(d.error || "network"));
        if (!d.text) return reject(new Error("no-speech"));
        S.interim = d.text; const q = el(); if (q) q.textContent = `“${d.text}”`;
        resolve(d.text);
      } catch { reject(new Error("network")); }
    };
    rec.start(250);
  });
}
// Upload recorded speech to Whisper; resolves with the text ("" when nothing usable came back)
async function whisperText(blob, ms = 15000) {
  const fd = new FormData(); fd.append("audio", blob, "speech");
  const ctl = window.AbortController ? new AbortController() : null;
  const t = ctl && setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(LNG.apiUrl("/api/assist/transcribe"), { method: "POST", body: fd, signal: ctl ? ctl.signal : undefined });
    if (res.status === 503) { serverSttOff = true; return ""; }
    if (!res.ok) return "";
    const d = await res.json().catch(() => ({}));
    return String(d.text || "").trim();
  } catch { return ""; } finally { if (t) clearTimeout(t); }
}
// Chrome / Edge: the browser's own voice typing shows the words live while you talk (as before), and the same speech is
// recorded at the same time. When you finish, Whisper re-writes the recording, which gets Tagalog / Taglish right;
// if Whisper is unavailable the live text is used as it is.
async function captureHybrid() {
  let stream = null, rec = null, killed = false;
  const chunks = [];
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const mime = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.start(250);
  } catch { rec = null; }
  const stopRec = () => new Promise(res => {
    if (!rec || rec.state === "inactive") return res();
    rec.onstop = () => res(); try { rec.stop(); } catch { res(); }
  });
  const release = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  recKill = () => { killed = true; recKill = null; stopRec().then(release); };
  let live = "";
  try { live = await capture(); }
  catch (e) { await stopRec(); release(); recKill = null; throw e; }
  await stopRec(); release(); recKill = null;
  if (killed) throw new Error("aborted");
  if (!rec || !chunks.length || serverSttOff) return live;
  const p = $("#la-interim"), fine = $(".la-listen .la-fine");
  if (fine) fine.innerHTML = `<span class="la-spin"></span> Checking the Tagalog words…`;
  const better = await whisperText(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
  if (better && better.length >= Math.min(4, live.length)) { S.interim = better; if (p) p.textContent = `“${better}”`; return better; }
  return live;
}
function renderListening() {
  body().innerHTML = `${head("cancelcap")}
    <div class="la-listen"><div class="la-orb"><button class="la-mic live" data-act="stopcap" aria-label="Stop listening">${icon("mic")}</button></div>
      <h2>Listening</h2><p>${S.micMode === "chat" ? "Ask anything, for example “Saan ang pinakamalapit na evacuation center?”" : "Tell us what is happening, for example “report flood”."}</p>
      <div class="la-wave" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="animation-delay:${(i % 7) * .09}s"></i>`).join("")}</div>
      <p class="la-fine" style="margin-top:8px">Take your time. I wait until you pause for about 3 seconds, or tap the mic when you are done.</p></div>
    ${S.micMode === "chat" ? "" : `<div class="la-chips" style="justify-content:center">${QUICK.map(([l, v]) => `<button class="la-chip" data-act="quick" data-v="${esc(v)}">${esc(l)}</button>`).join("")}</div>`}
    <button class="la-btn block" data-act="typeinstead">Type instead</button>`;
}
async function listen(mode = "report") {
  if ((!SR && !CAN_RECORD) || busy) return;
  busy = true; stopWake(); stopSpeaking(); S.interim = ""; S.micMode = mode; S.view = "listening"; S.msg = null;
  renderListening(); say(mode === "chat" ? "Listening. Ask your question." : "Listening. Say what is happening.");
  try {
    // live words (browser) + Whisper clean-up where voice typing exists; Safari/Firefox without it: record → Whisper
    const text = await (SR ? (CAN_RECORD ? captureHybrid() : capture())
      : captureRecorded());
    busy = false;
    if (S.view === "listening") { if (mode === "chat") sendChat(text, true); else reportFrom(text); }
  } catch (e) {
    busy = false;
    if (S.view === "listening") { if (mode === "chat") { S.chatErr = voiceError(e.message); renderChat(); } else { S.msg = voiceError(e.message); renderHome(); } }
  }
  if (!busy) setTimeout(startWake, 300);
}
function abortCapture() { if (recKill) recKill(); if (capKill) capKill(); const r = capRec; if (r) { r.onend = null; try { r.abort(); } catch {} } capRec = null; busy = false; }

// ---------------------------------------------------------------- Ask Lilikas (chat)
const SUGGEST = ["Ano ang panahon dito ngayon?", "Ano ang dapat kong ihanda para sa bagyo?", "Where is my nearest evacuation center?", "What do I do during an earthquake?"];
function bubble(m, i) {
  if (m.role === "user") return `<div class="la-b me">${esc(m.content)}</div>`;
  const src = m.weather ? "Weather is Open-Meteo model data, not an official PAGASA forecast." : m.web ? "Checked on the web. For safety decisions, follow local officials." : "For safety decisions, follow local officials.";
  return `<div class="la-brow"><div class="la-b bot">${esc(m.content)}<span class="src">${src}</span></div>${sayBtn(m)}</div>
    <div class="la-bx">${(m.guides || []).map((g, j) => guideCard(g, j, S.openCard === g.id)).join("")}
      ${m.suggest_report ? `<button class="la-btn white block" data-act="chatreport" data-i="${i}">${icon("send")} Send this as a report</button>` : ""}
      ${m.emergency ? call911(true) : ""}</div>`;
}
function renderChat() {
  S.view = "chat";
  const err = S.chatErr; S.chatErr = null;
  body().innerHTML = `${head("close", "home")}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><span class="la-tag">Ask Lilikas</span>
      <span class="la-fine" style="margin:0;display:flex;gap:6px;align-items:center">${icon("volume")} Tap the speaker to hear an answer</span></div>
    <div class="la-chat" id="la-chat">
      ${S.chat.length ? S.chat.map(bubble).join("") : `<div class="la-b bot">Kumusta! Ako si Lilikas, your AI assistant. Ask me anything: the weather anywhere, how to prepare, what to do in a flood or quake, or where to go. If someone is in danger, call 911 first.</div>
        <div class="la-sugg">${SUGGEST.map(q => `<button class="la-chip" data-act="ask" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>`}
      ${S.chatBusy ? `<div class="la-typing"><span class="la-spin"></span> Lilikas is thinking…</div>` : ""}
      ${err ? `<div class="la-msg">${esc(err)}</div>` : ""}
    </div>
    <form class="la-compose" id="la-chatform"><input id="la-cq" maxlength="500" placeholder="Type your question" aria-label="Your question" ${S.chatBusy ? "disabled" : ""}>
      <button type="button" class="la-mini" data-act="chatmic" ${(SR || CAN_RECORD) && !S.chatBusy ? "" : "disabled"} aria-label="Ask by voice">${icon("mic")}</button>
      <button class="la-btn red" ${S.chatBusy ? "disabled" : ""}>${icon("send")}</button>
      ${S.chat.length ? `<button type="button" class="la-mini" data-act="chatclear" aria-label="Start a new chat" title="New chat">${icon("x")}</button>` : ""}</form>`;
  const sc = root.querySelector(".la-scroll"); sc.scrollTop = sc.scrollHeight;
  if (!S.chatBusy) setTimeout(() => { const i = $("#la-cq"); if (i && document.activeElement !== i && !SR_LISTENING()) i.focus(); }, 40);
}
const SR_LISTENING = () => !!capRec;
let msgSeq = 0;
async function sendChat(text, byVoice) {
  text = String(text || "").trim(); if (!text || S.chatBusy) return;
  if (!S.open) open();
  S.chat.push({ role: "user", content: text, voice: !!byVoice });
  S.chatBusy = true; renderChat();
  const p = here();
  try {
    const d = await api("/api/assist/chat", { method: "POST", timeout: 45000,
      body: { lat: p.lat, lon: p.lon, messages: S.chat.map(m => ({ role: m.role, content: m.content })) } });
    const id = ++msgSeq;
    S.chat.push({ id, role: "assistant", content: d.reply, language: d.language, guides: d.guides || [], emergency: d.emergency, suggest_report: d.suggest_report, weather: !!d.weather, web: !!d.web, from: text });
    if (byVoice) speak(d.reply, { id, lang: d.language });
  } catch (e) {
    const g = offlineGuides(/baha|flood|tubig/i.test(text) ? "flood" : "other");
    S.chat.push({ id: ++msgSeq, role: "assistant", content: (e.status === 0 ? "I can't connect right now. " : e.message + " ") + (g.length ? "These saved guides may help:" : ""),
      guides: g, emergency: /trap|naipit|nalulunod|drown|saklolo|help me|sugatan|injured|sunog|fire/i.test(text), from: text });
  }
  S.chat = S.chat.slice(-30);
  S.chatBusy = false; if (S.view === "chat" || S.view === "listening") renderChat();
}
// ---- reading answers aloud
// Every Lilikas answer has a round speaker button: tap it to read the answer aloud, tap again to pause, tap again to
// continue. Answers to spoken questions are still read aloud by themselves. Filipino and Taglish answers use the real
// Tagalog voice made on the server (ElevenLabs) when it has a key; English answers, and any fallback, use the browser's
// own voice. Server audio is kept on this device (memory + Cache Storage), so replaying an answer, or hearing the same
// answer again later, starts at once and does not download again on a slow connection.
// "Hey Lilikas" listening pauses while Lilikas talks, so it does not hear itself.
const NOVELTY = /bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|junior|ralph|kathy|grandma|grandpa|rocko|sandy|shelley|eddy|flo|reed/i;
let voices = [];
const loadVoices = () => { try { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch { voices = []; } };
if (window.speechSynthesis) { loadVoices(); speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", loadVoices); }
function pickVoice(fil) {
  if (!voices.length) loadVoices();
  const ok = voices.filter(v => !NOVELTY.test(v.name));
  const by = re => ok.filter(v => re.test(v.lang));
  const best = list => list.find(v => /google|natural|neural|premium|enhanced|siri/i.test(v.name)) || list[0];
  if (fil) return best(by(/^(fil|tl)/i)) || best(by(/^id/i)) || best(by(/^ms/i)) || best(by(/^en-PH/i)) || best(by(/^en/i));
  return best(by(/^en-PH/i)) || ok.find(v => v.name === "Google US English") || best(by(/^en-US/i)) || best(by(/^en/i));
}
function speechText(t, fil) {
  return String(t)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\(?\b(?:www\.)?[a-z0-9-]+\.(?:gov|dost|com|org|ph)(?:\.[a-z]{2})?\b\)?/gi, "")
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*[-•·]\s*/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/(\d)\s*°\s*C\b/g, fil ? "$1 digri" : "$1 degrees")
    .replace(/(\d)\s*%/g, fil ? "$1 porsiyento" : "$1 percent")
    .replace(/(\d)\s*km\/h\b/gi, "$1 kilometers per hour")
    .replace(/(\d)\s*mm\b/g, "$1 millimeters")
    .replace(/(\d)\s*km\b/g, "$1 kilometers")
    .replace(/\b911\b/g, "9 1 1")
    .replace(/\bPAGASA\b/g, "Pag-asa").replace(/\bPHIVOLCS\b/g, "Fivolks").replace(/\bC?DRRMO\b/g, m => m.split("").join(" "))
    .replace(/[‑–—]/g, " ").replace(/\//g, fil ? " o " : " or ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\bBrgy\.\s*/g, "Barangay ").replace(/\bSt\.\s/g, "Saint ").replace(/\bDr\.\s/g, "Doctor ")
    .replace(/([:;,])\s*\n+/g, "$1 ").replace(/\n+/g, ". ").replace(/\s+/g, " ").replace(/([.!?:])\s*\./g, "$1").trim();
}
// The chat server says which language it answered in (fil, mixed or en); older answers are guessed from their words.
function isFil(text, lang) {
  if (lang === "fil" || lang === "mixed") return true;
  if (lang === "en") return false;
  const filN = (String(text).match(/\b(ang|ng|mga|sa|na|po|ka|mo|ko|kung|para|dito|ito|hindi|lang|ay|at|kapag|ngayon|nasa|kayo|tayo)\b/gi) || []).length;
  const enN = (String(text).match(/\b(the|and|is|are|you|your|to|of|in|it|with|for)\b/gi) || []).length;
  return filN >= 3 || (filN >= 2 && filN * 2 >= enN);
}
// Long answers are split at sentence ends into pieces the server can voice (max ~600 letters each); the next piece is
// fetched while the current one plays, so there is no gap and nothing is cut off.
function voiceChunks(clean, max = 600) {
  const out = [];
  clean.split(/(?<=[.!?])\s+/).forEach(x => {
    while (x.length > max) { const cut = x.lastIndexOf(" ", max) > 200 ? x.lastIndexOf(" ", max) : max; out.push(x.slice(0, cut)); x = x.slice(cut).trim(); }
    const last = out[out.length - 1];
    if (last && (last + " " + x).length <= max) out[out.length - 1] = last + " " + x; else if (x) out.push(x);
  });
  return out.map(x => x.trim()).filter(Boolean);
}

// -- the audio cache (memory first, then the browser's Cache Storage, which survives a reload)
const VOICE_CACHE = "lilikas-voice-v1", voiceMem = new Map();
const textKey = s => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + "-" + s.length.toString(36); };
function voiceKeep(text, blob) { voiceMem.set(text, blob); while (voiceMem.size > 40) voiceMem.delete(voiceMem.keys().next().value); }
let serverVoiceOffUntil = 0, voiceWarned = false;
async function fetchVoice(text) {
  if (voiceMem.has(text)) return voiceMem.get(text);
  const key = location.origin + "/__lilikas-voice/" + textKey(text);
  let cache = null;
  try {
    cache = await caches.open(VOICE_CACHE);
    const hit = await cache.match(key);
    if (hit) { const b = await hit.blob(); voiceKeep(text, b); return b; }
  } catch { cache = null; }          // no Cache Storage (private mode, plain http on a phone): memory only
  let res;
  try {
    res = await fetch(LNG.apiUrl("/api/assist/speak"), { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, lang: "fil" }) });
  } catch { const e = new Error("no connection to the server"); e.status = 0; throw e; }
  if (!res.ok) {
    let why = ""; try { why = (await res.json()).error || ""; } catch { /* not JSON */ }
    serverVoiceOffUntil = Date.now() + (res.status === 503 ? 300000 : res.status === 429 ? 30000 : 60000);
    const e = new Error(why || "voice error " + res.status); e.status = res.status; throw e;
  }
  const blob = await res.blob();
  voiceKeep(text, blob);
  if (cache) {
    cache.put(key, new Response(blob, { headers: { "Content-Type": blob.type || "audio/mpeg" } }))
      .then(() => cache.keys()).then(k => k.length > 120 && Promise.all(k.slice(0, k.length - 120).map(r => cache.delete(r)))).catch(() => {});
  }
  return blob;
}
// Say why the Tagalog voice is not used, once per visit, instead of silently switching to a worse-sounding voice.
function voiceProblem(e) {
  console.warn("Lilikas voice:", e && e.message);
  if (voiceWarned) return; voiceWarned = true;
  const why = String((e && e.message) || "unknown error").replace(/\.?\s*The browser voice is used instead\.?$/i, "").replace(/\.$/, "");
  LNG.toast(`Tagalog voice is not available right now (${why}). Using this device's voice instead.`, 7000);
}

// -- one reusable audio element. Phones (iPhone Safari especially) only let a page play sound after a tap, and only on
// an element that was started during a tap, so the first tap anywhere in the panel "unlocks" it with a moment of silence.
let audioEl = null, audioUnlocked = false;
function silentWav() {
  const n = 400, b = new ArrayBuffer(44 + n), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  try { audioEl = audioEl || new Audio(); audioEl.src = silentWav(); audioEl.play().catch(() => { audioUnlocked = false; }); } catch { audioUnlocked = false; }
  try { if (window.speechSynthesis && !speechSynthesis.speaking) speechSynthesis.speak(new SpeechSynthesisUtterance(" ")); } catch { /* optional */ }
}

// -- the player: one answer at a time. state: idle | loading | playing | paused
const SAY = { id: null, state: "idle", run: 0, seg: 0, audio: false, resolve: null, parts: [], part: 0, next: null, wakeHeld: false };
function sayBtn(m) {
  const st = m.id != null && m.id === SAY.id ? SAY.state : "idle";
  const label = st === "playing" ? "Pause reading" : st === "paused" ? "Continue reading" : st === "loading" ? "Stop" : "Read this answer aloud";
  return `<button type="button" class="la-say ${st}" data-act="say" data-id="${m.id}" aria-label="${label}" title="${label}" aria-pressed="${st === "playing"}">${
    st === "loading" ? '<span class="la-spin"></span>' : icon(st === "playing" ? "pause" : "volume")}</button>`;
}
function paintSay() {
  root.querySelectorAll('[data-act="say"]').forEach(b => { const m = S.chat.find(x => String(x.id) === b.dataset.id); if (m) b.outerHTML = sayBtn(m); });
}
function sayState(id, state) { SAY.id = state === "idle" ? null : id; SAY.state = state; paintSay(); }
function toggleSay(id) {
  const m = S.chat.find(x => String(x.id) === String(id)); if (!m) return;
  if (SAY.id === m.id && SAY.state === "playing") {                        // pause
    SAY.seg++; sayState(m.id, "paused");
    if (SAY.audio) { try { audioEl.pause(); } catch { /* ignore */ } } else { try { speechSynthesis.cancel(); } catch { /* ignore */ } }
    return;
  }
  if (SAY.id === m.id && SAY.state === "paused") {                         // continue where it stopped
    sayState(m.id, "playing");
    if (SAY.audio) { if (audioEl.src) audioEl.play().catch(() => {}); } else if (SAY.next) SAY.next(++SAY.seg);
    return;
  }
  if (SAY.id === m.id && SAY.state === "loading") return stopSpeaking();
  speak(m.content, { id: m.id, lang: m.language });
}
function speak(text, opts = {}) {
  const held = SAY.wakeHeld; SAY.wakeHeld = false;
  stopSpeaking();
  const fil = isFil(text, opts.lang), clean = speechText(text, fil); if (!clean) return;
  const id = opts.id ?? null, run = SAY.run;
  const wasWake = held || !!(S.wake && wakeRec); if (wasWake) { stopWake(); SAY.wakeHeld = true; }
  const finish = () => {
    if (run !== SAY.run) return;
    SAY.audio = false; SAY.next = null; sayState(id, "idle");
    if (SAY.wakeHeld) { SAY.wakeHeld = false; if (S.wake) setTimeout(startWake, 400); }
  };
  sayState(id, "loading");
  const browser = () => { if (run === SAY.run) speakBrowser(clean, fil, run, id, finish); };
  if (fil && Date.now() >= serverVoiceOffUntil) speakServer(clean, run, id, finish).then(ok => { if (!ok) browser(); });
  else browser();
}
async function speakServer(clean, run, id, finish) {
  const parts = voiceChunks(clean);
  let next = fetchVoice(parts[0]);
  try { await next; } catch (e) { voiceProblem(e); return false; }
  for (let i = 0; i < parts.length; i++) {
    let blob;
    try { blob = await next; } catch (e) { voiceProblem(e); break; }
    if (run !== SAY.run) return true;
    next = i + 1 < parts.length ? fetchVoice(parts[i + 1]) : null;
    if (next) next.catch(() => {});
    const url = URL.createObjectURL(blob);
    audioEl = audioEl || new Audio();
    SAY.audio = true;
    const ok = await new Promise(resolve => {
      SAY.resolve = resolve;
      audioEl.onended = () => resolve(true); audioEl.onerror = () => resolve(false);
      audioEl.src = url;
      if (SAY.state !== "paused") audioEl.play().then(() => { if (run === SAY.run && SAY.state === "loading") sayState(id, "playing"); }).catch(() => resolve(false));
    });
    SAY.resolve = null; URL.revokeObjectURL(url);
    if (!ok && i === 0 && run === SAY.run) { SAY.audio = false; return false; }   // the phone blocked the sound: use the browser voice
    if (!ok || run !== SAY.run) break;
  }
  finish();
  return true;
}
function speakBrowser(clean, fil, run, id, finish) {
  if (!window.speechSynthesis) return finish();
  const voice = pickVoice(fil), parts = [];
  // sentences end at . ! ? followed by a space (so "28.2" and "1.5" stay whole); short ones are joined so it flows
  clean.split(/(?<=[.!?])\s+/).forEach(x => { const last = parts[parts.length - 1]; if (last && (last + " " + x).length < 180) parts[parts.length - 1] = last + " " + x; else parts.push(x); });
  SAY.parts = parts.map(x => x.trim()).filter(Boolean); SAY.part = 0; SAY.audio = false;
  // Pausing cancels the sentence being read and continue starts that sentence again (Chrome's own pause is unreliable).
  SAY.next = seg => {
    if (run !== SAY.run || seg !== SAY.seg) return;
    if (SAY.part >= SAY.parts.length) return finish();
    const u = new SpeechSynthesisUtterance(SAY.parts[SAY.part]);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = fil ? "fil-PH" : "en-US";
    u.rate = fil ? 0.95 : 1; u.pitch = 1;
    u.onstart = () => { if (run === SAY.run && SAY.state === "loading") sayState(id, "playing"); };
    u.onend = u.onerror = () => { if (run !== SAY.run || seg !== SAY.seg) return; SAY.part++; SAY.next(seg); };
    speechSynthesis.speak(u);
  };
  SAY.next(++SAY.seg);
}
function stopSpeaking() {
  SAY.run++; SAY.seg++; SAY.next = null;
  try { window.speechSynthesis && speechSynthesis.cancel(); } catch { /* ignore */ }
  if (audioEl) { try { audioEl.pause(); } catch { /* ignore */ } }
  if (SAY.resolve) { const r = SAY.resolve; SAY.resolve = null; r(false); }
  SAY.audio = false;
  if (SAY.state !== "idle") sayState(null, "idle");
}
const guessFil = t => (String(t).match(/\b(ang|ng|mga|sa|na|po|ka|mo|ko|kung|para|dito|ito|hindi|lang|ay|at|kapag|ngayon|mo|nasa)\b/gi) || []).length >= 2;

// ---------------------------------------------------------------- draft → countdown → send
let cdTimer = null;
const TYPE_ONLY = { flood: "flood", landslide: "landslide", earthquake: "earthquake", fire: "fire" };
async function reportFrom(text) {
  text = String(text).trim(); if (!text) return;
  S.view = "drafting"; S.msg = null;
  body().innerHTML = `${head("cancel")}<div class="la-heard"><small>We heard</small><p>“${esc(text)}”</p></div>
    <p class="la-fine" style="margin-top:12px"><span class="la-spin"></span> Reading what you said…</p>${call911(false)}`;
  let d;
  try { d = await api("/api/assist/draft-report", { method: "POST", body: { text } }); }
  catch (e) {
    if (S.view !== "drafting") return;
    if (e.status === 0) d = localDraft(text);                     // no signal: read it with simple on-device rules
    else { S.msg = e.message; return renderHome(); }
  }
  if (S.view !== "drafting") return;
  S.draft = { report_type: d.report_type, water_level: d.water_level, people_count: d.people_count, life_in_danger: d.life_in_danger,
    needs: d.needs || [], quote: d.quote || text, note: "", sending: false,
    language: d.language, translation: d.translation || null, translation_lang: d.translation_lang || "en" };
  S.err = null; S.editing = null; S.left = 5;
  S.paused = S.draft.needs.includes("report_type");            // we can't send "other" without asking what it is
  renderDraft(); if (!S.paused) startCountdown();
}
function localDraft(text) {
  const t = text.toLowerCase();
  const type = /guho|landslide/.test(t) ? "landslide" : /lindol|earthquake/.test(t) ? "earthquake" : /sunog|fire/.test(t) ? "fire" : /baha|flood|tubig/.test(t) ? "flood" : null;
  const lvl = [["over_head", /ulo|leeg|lampas/], ["chest", /dibdib|chest/], ["waist", /baywang|bewang|waist/], ["thigh", /hita|thigh/], ["knee", /tuhod|knee/], ["ankle", /bukong|ankle|paa/]].find(([, r]) => r.test(t));
  const danger = /nalulunod|drown|trapped|naipit|rescue|saklolo|tulong|help me|sugatan|injured|bleeding/.test(t);
  return { report_type: type || "other", water_level: type === "flood" ? (lvl ? lvl[0] : "unknown") : null, people_count: null,
    life_in_danger: danger, needs: type ? ["people_count"] : ["report_type", "people_count"], quote: text };
}
const sendTo = () => { const b = S.ctx && S.ctx.barangay, n = S.contacts.length;
  return `${b ? `Barangay ${b}` : "Batangas City responders"}${n ? ` and ${n} family contact${n > 1 ? "s" : ""}` : ""}`; };
function subtitle() {
  const d = S.draft;
  if (d.sending) return "Sending…";
  if (S.err) return esc(S.err);
  if (S.paused) return d.needs.includes("report_type") ? "Choose what kind of report this is, then tap Send now." : "Paused. Check the details, then tap Send now.";
  return `To ${esc(sendTo())} in ${S.left} second${S.left === 1 ? "" : "s"}.`;
}
function ringHtml() {
  const C = 2 * Math.PI * 31, off = C * (1 - (S.paused ? 1 : S.left / 5));
  return `<div class="la-ring" aria-hidden="true"><svg width="70" height="70"><circle cx="35" cy="35" r="31" fill="none" stroke="#ffffff22" stroke-width="5"/>
    <circle id="la-arc" cx="35" cy="35" r="31" fill="none" stroke="#ff5a5a" stroke-width="5" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}" style="transition:stroke-dashoffset 1s linear"/></svg>
    <div class="num" id="la-num">${S.paused ? "Ⅱ" : S.left}</div></div>`;
}
function rowHtml(key, ic, label, value, miss) {
  const d = S.draft;
  if (S.editing === key) {
    let ctl = "";
    if (key === "report_type") ctl = `<select id="la-ed">${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${k === d.report_type ? "selected" : ""}>${v}</option>`).join("")}</select>`;
    if (key === "water_level") ctl = `<select id="la-ed">${Object.entries(LEVEL_LABEL).map(([k, v]) => `<option value="${k}" ${k === (d.water_level || "unknown") ? "selected" : ""}>${v}</option>`).join("")}</select>`;
    if (key === "location") ctl = `<input id="la-ed" maxlength="160" placeholder="Landmark or street (optional)" value="${esc(d.note)}">`;
    if (key === "people_count") ctl = `<input id="la-ed" type="number" min="1" max="500" value="${d.people_count || ""}" placeholder="How many people?">`;
    return `<div class="la-row">${icon(ic)}<div><small>${label}</small>${ctl}</div><button class="ed" data-act="done" data-k="${key}">Done</button></div>`;
  }
  return `<div class="la-row">${icon(ic)}<div><small>${label}</small><b class="${miss ? "miss" : ""}">${esc(value)}</b></div>${key ? `<button class="ed" data-act="edit" data-k="${key}">${miss ? "Add" : "Edit"}</button>` : "<span></span>"}</div>`;
}
function renderDraft() {
  S.view = "draft"; const d = S.draft, brgy = S.ctx && S.ctx.barangay;
  body().innerHTML = `${head("cancel")}
  ${d.life_in_danger ? `${call911(true, "This sounds serious. Call 911 now.")}<div style="height:12px"></div>` : ""}
  <div class="la-send">${ringHtml()}<div><b>Sending your ${esc(TYPE_ONLY[d.report_type] || "hazard")} report</b><small id="la-sub">${subtitle()}</small></div></div>
  <div class="la-btns"><button class="la-btn white" data-act="cancel">Cancel</button><button class="la-btn" data-act="sendnow" ${d.sending ? "disabled" : ""}>Send now ${icon("arrowR")}</button></div>
  <div class="la-sec">Your report</div>
  <div class="la-rows">
    ${rowHtml("report_type", "waves", "Report", TYPE_LABEL[d.report_type] || "Other", d.needs.includes("report_type"))}
    ${d.report_type === "flood" ? rowHtml("water_level", "info", "Water level", LEVEL_LABEL[d.water_level || "unknown"], (d.water_level || "unknown") === "unknown") : ""}
    ${rowHtml("location", "pin", "Location", (brgy ? `Brgy. ${brgy}, Batangas City` : here().label) + (d.note ? ` · ${d.note}` : ""), false)}
    ${rowHtml("people_count", "users", "People with you", d.people_count ? String(d.people_count) : "Not stated", !d.people_count)}
    ${rowHtml("", "bell", "Send to", sendTo(), false)}
  </div>
  <p class="la-quote">From what you said: “${esc(d.quote)}”</p>
  ${trBlock(d)}
  ${d.life_in_danger ? "" : call911(false)}`;
  const ed = $("#la-ed"); if (ed) ed.focus();
}
const LANG_NAME = { en: "English", fil: "Filipino" };
function trBlock(d) {
  if (d.translation) return `<div class="la-tr"><small>${icon("globe")} In ${LANG_NAME[d.translation_lang] || "English"} · AI translation</small><p>${esc(d.translation)}</p></div>`;
  if (d.language === "en") return "";
  return `<div class="la-tr off"><small>${icon("globe")} Original words</small><p>This will be sent in the words you used.</p></div>`;
}
function startCountdown() {
  clearInterval(cdTimer); S.left = 5; say("Sending your report in 5 seconds. Press Cancel to stop."); tick();
  cdTimer = setInterval(() => {
    if (S.paused || S.view !== "draft") { clearInterval(cdTimer); return; }
    S.left -= 1; tick(); if (S.left <= 0) { clearInterval(cdTimer); sendReport(); }
  }, 1000);
}
function tick() {
  const n = $("#la-num"), a = $("#la-arc"), s = $("#la-sub");
  if (n) n.textContent = Math.max(S.left, 0); if (s) s.innerHTML = subtitle();
  if (a) { const C = 2 * Math.PI * 31; requestAnimationFrame(() => a.setAttribute("stroke-dashoffset", C * (1 - Math.max(S.left, 0) / 5))); }
}
function pause() { if (S.paused) return; S.paused = true; clearInterval(cdTimer); say("Paused."); }
function payloadOf(d) {
  const p = here();
  return { report_type: d.report_type, water_level: d.report_type === "flood" ? (d.water_level || "unknown") : null,
    people_count: d.people_count || null, lat: p.lat, lon: p.lon, barangay: (S.ctx && S.ctx.barangay) || "", location_note: d.note,
    quote: d.quote, translation: d.translation || null, life_in_danger: d.life_in_danger, family_contacts: S.contacts.length,
    client_id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) };
}
async function sendReport() {
  const d = S.draft; if (!d || d.sending) return;
  clearInterval(cdTimer); d.sending = true; S.err = null; S.paused = false; renderDraft();
  const payload = d.payload || (d.payload = payloadOf(d));
  try {
    const j = await api("/api/assist/report", { method: "POST", body: payload });
    S.sent = { ...j, payload }; remember(j, payload); renderSent();
  } catch (e) {
    if (e.status === 0) { queue(payload); S.sent = { payload, offline: true }; return renderOffline(); }
    d.sending = false; S.err = e.message + " Tap Send now to try again."; S.paused = true; renderDraft();
  }
}
function smsLink(c, p) {
  const lvl = p.water_level && p.water_level !== "unknown" ? `, ${LEVEL_LABEL[p.water_level].toLowerCase()}` : "";
  const ppl = p.people_count ? `, ${p.people_count} people` : "";
  const msg = `${TYPE_LABEL[p.report_type]} report from Lilikas Na Ga${lvl}${ppl}. Near ${p.barangay ? "Brgy. " + p.barangay : "Batangas City"}. Map: https://www.google.com/maps?q=${p.lat},${p.lon}`;
  return `sms:${encodeURIComponent(c.phone)}?&body=${encodeURIComponent(msg)}`;
}
function family(p) { return S.contacts.length ? `<div class="la-sec">Let your family know</div>${S.contacts.map(c => `<a class="la-btn block" style="margin-bottom:8px;text-decoration:none" href="${smsLink(c, p)}">${icon("msg")} Text ${esc(c.name)}</a>`).join("")}` : ""; }
function renderSent() {
  S.view = "sent"; const s = S.sent, p = s.payload, when = LNG.fmtTime(s.created || new Date().toISOString());
  body().innerHTML = `${head("home")}
    <div class="la-ok"><span class="b">${icon("check")}</span><div><b>Report sent</b><small>${esc(sendTo())} · ${when} · Ref ${esc(s.id || "")}</small></div></div>
    ${p.translation ? `<div class="la-tr"><small>${icon("globe")} What you reported, translated</small><p>${esc(p.translation)}</p></div>` : ""}
    <span class="la-tag">Picked for your situation</span><h2 class="la-h2">Do this now</h2>
    <div class="la-chips">${(s.chips || []).map(x => `<span class="la-chip">${esc(x)}</span>`).join("")}</div>
    ${(s.guides || []).map((g, i) => guideCard(g, i, false)).join("")}
    ${whyBox((s.evidence || []).map(t => ({ kind: "report", text: t })))}
    ${family(p)}${call911(p.life_in_danger, "Call 911")}
    <div style="height:10px"></div><button class="la-btn block" data-act="home">Done</button>`;
  say("Report sent.");
}
function renderOffline() {
  S.view = "offline"; const p = S.sent.payload, g = offlineGuides(p.report_type);
  body().innerHTML = `${head("home")}
    <div class="la-wait"><span class="b">${icon("clock")}</span><div><b>Saved on this device</b><small>No signal. We will send it as soon as you are back online.</small></div></div>
    <div class="la-queued"><span>${esc(TYPE_LABEL[p.report_type])} report · waiting for signal</span><button class="la-link" data-act="flush">Try again</button></div>
    <span class="la-tag">Works without signal</span><h2 class="la-h2">Do this now</h2>
    <p class="la-fine" style="margin-top:-4px">Picked from guides saved in your browser.</p>
    ${g.length ? g.map((x, i) => guideCard(x, i, false)).join("") : `<div class="la-msg">No guides are saved on this device yet. Open Assist once while online to save them.</div>`}
    ${family(p)}${call911(true, "Call 911")}`;
  say("No signal. Report saved on this device.");
}
function cancelDraft() { clearInterval(cdTimer); S.draft = null; S.err = null; renderHome(); say("Report cancelled."); }

// ---------------------------------------------------------------- offline outbox
// Reports sent from this browser, newest first, so the Alerts page can show their status (id + private client code).
function remember(j, p) { if (!j || !j.id || !p.client_id) return; const list = store.get("myReports", []).filter(r => r.id !== j.id);
  store.set("myReports", [{ id: j.id, code: p.client_id, type: p.report_type, created: j.created || new Date().toISOString() }, ...list].slice(0, 20)); }
function queue(payload) { S.queue = S.queue.filter(q => q.client_id !== payload.client_id); S.queue.push({ ...payload, queued_at: new Date().toISOString() }); store.set("outbox", S.queue); }
let flushing = false;
async function flush(manual) {
  if (flushing || !S.queue.length) return; flushing = true;
  let sent = 0;
  for (const q of [...S.queue]) {
    try { remember(await api("/api/assist/report", { method: "POST", body: q }), q); S.queue = S.queue.filter(x => x.client_id !== q.client_id); store.set("outbox", S.queue); sent++; }
    catch (e) { if (e.status === 0) break; S.queue = S.queue.filter(x => x.client_id !== q.client_id); store.set("outbox", S.queue); }
  }
  flushing = false;
  if (sent) LNG.toast(`${sent} saved report${sent > 1 ? "s were" : " was"} sent.`);
  else if (manual) LNG.toast("Still no connection. We will keep trying.");
  if (S.open && (S.view === "home" || S.view === "offline")) { if (!S.queue.length && S.view === "offline") renderHome(); else if (S.view === "home") renderHome(); }
}
window.addEventListener("online", () => flush(false));
setTimeout(() => flush(false), 1500);

// ---------------------------------------------------------------- events
root.addEventListener("click", e => {
  unlockAudio();
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act;
  if (act === "say") return toggleSay(el.dataset.id);
  if (act === "close") return close();
  if (act === "home") return renderHome();
  if (act === "mic") return needSetup(() => listen("report"));
  if (act === "chatmic") { if (recStop) { recStop(); return; } if (capRec) { capStop && capStop(); return; } return needSetup(() => listen("chat")); }
  if (act === "chat") return renderChat();
  if (act === "ask") return sendChat(el.dataset.q, false);
  if (act === "chatclear") { stopSpeaking(); S.chat = []; return renderChat(); }
  if (act === "chatreport") { const m = S.chat[+el.dataset.i]; stopSpeaking(); return reportFrom(m && m.from ? m.from : ""); }
  if (act === "setup-ok") { store.set("voiceSetup", true); const f = S.afterSetup || (() => listen("report")); S.afterSetup = null; return f(); }
  if (act === "stopcap") { if (recStop) recStop(); else if (capStop) capStop(); return; }
  if (act === "cancelcap") { abortCapture(); if (S.micMode === "chat") renderChat(); else renderHome(); setTimeout(startWake, 300); return; }
  if (act === "quick") { abortCapture(); return reportFrom(el.dataset.v); }
  if (act === "typeinstead") { abortCapture(); renderHome(); setTimeout(() => { const i = $("#la-text"); i && i.focus(); }, 30); return; }
  if (act === "geo") { location.href = "location.html?next=" + encodeURIComponent(location.pathname.split("/").pop()); return; }
  if (act === "retry") return loadCtx(false);
  if (act === "flush") return flush(true);
  if (act === "card") { S.openCard = S.openCard === el.dataset.id ? null : el.dataset.id; if (S.view === "home") renderCtx(); else if (S.view === "chat") renderChat(); return; }
  if (act === "all") return showGuides(el.dataset.topic);
  if (act === "delcon") { S.contacts.splice(+el.dataset.i, 1); store.set("contacts", S.contacts); renderHome(); $("#la-contacts").open = true; return; }
  if (act === "cancel") return cancelDraft();
  if (act === "sendnow") return sendReport();
  if (act === "edit") { pause(); S.editing = el.dataset.k; return renderDraft(); }
  if (act === "done") {
    const d = S.draft, k = el.dataset.k, v = ($("#la-ed") || {}).value;
    if (k === "report_type") { d.report_type = v; d.needs = d.needs.filter(x => x !== "report_type"); d.water_level = v === "flood" ? (d.water_level || "unknown") : null; }
    if (k === "water_level") d.water_level = v;
    if (k === "location") d.note = (v || "").trim();
    if (k === "people_count") d.people_count = Math.max(1, Math.min(500, parseInt(v, 10) || 0)) || null;
    d.payload = null; S.editing = null; S.paused = true; return renderDraft();
  }
});
root.addEventListener("submit", e => {
  e.preventDefault(); unlockAudio();
  if (e.target.id === "la-form") { const t = $("#la-text").value.trim(); if (t) reportFrom(t); }
  if (e.target.id === "la-askform") { const t = $("#la-q").value.trim(); if (t) sendChat(t, false); else renderChat(); }
  if (e.target.id === "la-chatform") { const t = $("#la-cq").value.trim(); if (t) sendChat(t, false); }
  if (e.target.id === "la-conform") {
    const name = $("#la-cn").value.trim(), phone = $("#la-cp").value.trim();
    if (!name || !/^\+?[\d\s-]{7,15}$/.test(phone)) { S.msg = "Enter a name and a mobile number (for example 0917 123 4567)."; return renderHome(); }
    S.contacts.push({ name: name.slice(0, 40), phone }); store.set("contacts", S.contacts); renderHome(); $("#la-contacts").open = true;
  }
});
root.addEventListener("change", e => {
  if (e.target.id === "la-wake") { if (e.target.checked && !store.get("voiceSetup", false)) { e.target.checked = false; return renderSetup(() => { renderHome(); setWake(true); }); } setWake(e.target.checked); }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !S.open) return;
  if (S.view === "draft") cancelDraft(); else if (S.view === "listening") { abortCapture(); if (S.micMode === "chat") renderChat(); else renderHome(); } else close();
});
document.addEventListener("click", e => { if (e.target.closest("[data-assist-open]")) { e.preventDefault(); open(); } });
backdrop.addEventListener("click", () => { if (S.view !== "draft") close(); });

// ---------------------------------------------------------------- open / close
let pollTimer = null, lastLoc = "";
function open(view) {
  if (!S.open) { S.open = true; root.classList.add("on"); backdrop.classList.add("on"); }
  if (view === "mic") return needSetup(() => listen("report"));
  if (view === "chat") return renderChat();
  if (S.view === "chat") renderChat(); else if (S.view === "home" || !S.draft) renderHome();
  cacheGuides();          // the guide library stays on this device for answers with no signal
  setTimeout(() => { const x = root.querySelector(".la-x"); x && x.focus(); }, 260);
}
function close() {
  S.open = false; root.classList.remove("on"); backdrop.classList.remove("on"); clearInterval(pollTimer);
  if (S.view === "draft") { clearInterval(cdTimer); S.draft = null; }      // a pending report is cancelled when the panel closes
  abortCapture(); stopSpeaking(); if (S.view !== "chat") S.view = "home";
}
function setLocation() { S.ctx = null; }
LNG.on("location", setLocation);
window.LilikasAssist = { open, close, setLocation };
// turned on last time: try again quietly (some browsers only allow listening after a tap, then it simply stays off)
// Turned on last time: start again only if the microphone is already allowed (a new prompt needs a tap on the switch)
if (SR && store.get("wake", false)) {
  const resume = () => { S.wake = true; setTimeout(() => { wakeRestart = "auto"; startWake(); }, 600); };
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "microphone" }).then(p => { if (p.state === "granted") resume(); else store.set("wake", false); }).catch(resume);
  } else resume();
}
if (new URLSearchParams(location.search).get("assist")) setTimeout(() => open(new URLSearchParams(location.search).get("assist")), 300);
})();
