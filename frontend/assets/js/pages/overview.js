/* Overview (Figma: Overview · Desktop / Overview · Mobile web) */
(() => {
"use strict";
const { $, esc, icon, api } = LNG;
let kit = null, seq = 0, lastD = null;

function greet() {
  const u = LNG.user();
  $("#greet").textContent = LNG.t(LNG.greeting());
  $("#greet-name").innerHTML = u ? `, <span class="hl">${esc(u.first_name)}!</span>` : "!";
}

// 7-day forecast strip (today + 6 days): weather icon, condition, high / low temperature and chance of rain.
// Icons are drawn here in the site's colours (no image files), condition names follow the WMO weather codes.
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WX = code => code == null ? ["cloud", "—"] : code <= 1 ? ["sun", "Sunny"] : code === 2 ? ["partly", "Partly cloudy"]
  : code === 3 ? ["cloud", "Cloudy"] : code <= 48 ? ["fog", "Foggy"] : code <= 57 ? ["drizzle", "Drizzle"]
  : code === 65 || code === 67 || code === 82 ? ["rain", "Heavy rain"] : code <= 82 ? ["rain", "Rainy"] : ["storm", "Storm"];
const SUN = `<circle cx="26" cy="22" r="9" fill="#ffc94a"/><g stroke="#ffc94a" stroke-width="2.4" stroke-linecap="round"><path d="M26 6v4M26 34v4M10 22h4M38 22h4M14.7 10.7l2.8 2.8M34.5 30.5l2.8 2.8M14.7 33.3l2.8-2.8M34.5 13.5l2.8-2.8"/></g>`;
const CLOUD = (x = 0, y = 0, f = "#fff", o = 1) => `<path transform="translate(${x} ${y})" opacity="${o}" fill="${f}" d="M17 40h22a8 8 0 0 0 .8-16A11 11 0 0 0 18.6 21 9.5 9.5 0 0 0 17 40z"/>`;
const DROPS = (c = "#7fc4ff") => `<g stroke="${c}" stroke-width="2.4" stroke-linecap="round"><path d="M20 44l-2 5M29 44l-2 5M38 44l-2 5"/></g>`;
const WX_SVG = {
  sun: SUN,
  partly: `<g transform="translate(-6 -4)">${SUN}</g>${CLOUD(2, 4)}`,
  cloud: `${CLOUD(-6, -6, "#e9dede", .9)}${CLOUD(2, 2)}`,
  fog: `${CLOUD(0, -4)}<g stroke="#f0e6e6" stroke-width="2.4" stroke-linecap="round"><path d="M12 44h28M16 49h24"/></g>`,
  drizzle: `${CLOUD(0, -4)}<g stroke="#9fd2ff" stroke-width="2" stroke-linecap="round"><path d="M22 43l-1 3M31 43l-1 3"/></g>`,
  rain: `${CLOUD(0, -5)}${DROPS()}`,
  storm: `${CLOUD(0, -5, "#d9cfd2")}<path d="M29 37l-6 9h5l-3 8 9-11h-5l3-6z" fill="#ffc94a"/>`,
};
function chart(week) {
  const todayIso = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);          // Philippine date
  const days = (week || []).filter(d => d.date >= todayIso).slice(0, 7);
  if (!days.length || days.every(d => d.t_max == null)) return `<p class="note">No 7-day forecast to show right now.</p>`;
  const cols = days.map((d, i) => {
    const [ic, name] = WX(d.code), dt = new Date(d.date + "T00:00");
    const label = i === 0 ? "Today" : DAY[dt.getDay()];
    const full = dt.toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric" });
    return `<div class="fc-day ${i === 0 ? "today" : ""}" role="listitem"
        aria-label="${i === 0 ? "Today" : full}: ${name}, high ${d.t_max} degrees, low ${d.t_min} degrees${d.rain_chance != null ? `, ${d.rain_chance} percent chance of rain` : ""}">
      <span class="fc-name">${label}</span><span class="fc-date">${dt.toLocaleDateString("en-PH", { month: "short", day: "numeric" })}</span>
      <svg class="fc-ic" viewBox="0 0 52 54" aria-hidden="true">${WX_SVG[ic]}</svg>
      <span class="fc-cond">${name}</span>
      <span class="fc-hi">${d.t_max ?? "–"}°</span><span class="fc-lo">${d.t_min ?? "–"}°</span>
      ${d.rain_chance != null ? `<span class="fc-rain" title="Chance of rain">${icon("rain")}${d.rain_chance}%</span>` : ""}
    </div>`;
  }).join("");
  const wet = days.filter(d => (d.rain_chance ?? 0) >= 60 || (d.code ?? 0) >= 61);
  const hot = days.reduce((a, d) => (d.t_max ?? -99) > (a.t_max ?? -99) ? d : a, days[0]);
  const dayName = d => d.date === todayIso ? "today" : new Date(d.date + "T00:00").toLocaleDateString("en-PH", { weekday: "long" });
  const summary = (wet.length ? `Rain likely ${wet.length === 1 ? "on " + dayName(wet[0]) : `on ${wet.length} days, starting ${dayName(wet[0])}`}. ` : "No heavy rain expected this week. ")
    + `Hottest: ${dayName(hot)} at ${hot.t_max}°C.`;
  return `<div class="fc-wrap"><div class="fc-head"><b>7-day forecast</b><span>°C · high / low</span></div>
    <div class="fc-strip" role="list">${cols}</div></div><p class="rv-sum">${summary}</p>`;
}

function renderRisk(d) {
  const r = d.risk, el = $("#risk");
  el.dataset.level = r.level;
  el.innerHTML = `
    <span class="help-tag">${icon("heart")}Batangas City responders are ready to help</span>
    <h2><span class="ib">${icon(r.level === "low" ? "checkCircle" : "alert")}</span>${esc(r.title)}</h2>
    <p>${esc(r.text)}</p>
    <div class="tiles"><div>Susceptibility<b>${esc(r.susceptibility)}</b></div><div>Temperature<b>${d.rain.temp_c == null ? "–" : d.rain.temp_c + "°C"}</b></div><div>Order<b>${d.evacuation_order.active ? "Active" : "None"}</b></div></div>
    <div class="order ${d.evacuation_order.active ? "on" : ""}">${icon("info")}${d.evacuation_order.active
      ? `Official evacuation order: ${esc(d.evacuation_order.title)} (${esc(d.evacuation_order.source)}). Follow local authorities.`
      : LNG.t("No official evacuation order")}</div>
    <div class="acts"><a class="btn primary" href="map.html">${icon("map")} <span data-i18n>View map & evacuation</span></a>
      <a class="btn dark" href="#why">Why this assessment?</a></div>`;
  LNG.applyI18n(el);
}

// Rain classes from backend/weather.py (modelled on PAGASA rainfall intensity terms)
const RAIN_BADGE = { none: "ok", light: "info", moderate: "info", heavy: "warn", intense: "warn", torrential: "warn" };

function renderRain(d, w) {
  // w = /api/weather (Open-Meteo: rain class, next 24 h, 7 days back + 7 ahead). Until it arrives, or if the
  // weather service is down, the card uses the rain numbers already in /api/overview.
  if (w && w.rain) {
    const r = w.rain, heavy = RAIN_BADGE[r.class] === "warn";
    const week = (w.daily || []).map(x => ({ ...x, date: x.date, mm: x.mm, kind: x.kind === "forecast" ? "forecast" : x.kind === "today" ? "today" : "observed" }));
    const today = (w.daily || []).find(x => x.kind === "today");
    $("#rain-body").innerHTML = `
      <span class="badge ${RAIN_BADGE[r.class] || "info"}" style="margin-top:10px">${heavy ? icon("rain") + " " : ""}${esc(r.class === "none" ? "No rain right now" : r.label + " now")}</span>
      <div class="big">${w.temp_now ?? "–"}<small>°C</small></div>
      <div class="rain-what">right now${today && today.code != null ? ` · ${WX(today.code)[1].toLowerCase()} today` : ""}</div>
      <div class="rain-now">
        <span>Today's high / low<b>${today && today.t_max != null ? `${today.t_max}° / ${today.t_min}°` : "–"}</b></span>
        <span>Chance of rain today<b>${today && today.rain_chance != null ? today.rain_chance + "%" : "–"}</b></span>
      </div>
      <div class="rain-upd">${icon("clock")} Updates every hour · last checked ${new Date().toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}</div>
      ${chart(week)}
      <p class="note">Rain can increase flood risk in susceptible areas. Stay alert to changing conditions.</p>`;
    return;
  }
  const mm = d.rain.last_3h_mm;
  $("#rain-body").innerHTML = `
    ${d.rain.heavy ? `<span class="badge warn" style="margin-top:10px">${icon("rain")} Heavy rain</span>` : mm ? `<span class="badge info" style="margin-top:10px">Light rain</span>` : `<span class="badge ok" style="margin-top:10px">No rain now</span>`}
    <div class="big">${mm == null ? "–" : mm}<small> mm</small></div>
    <div class="muted serif" style="font-size:12px">${mm == null ? "No rain total for the last 3 hours" : "over the last 3 hours"}</div>
    ${chart(d.rain.week)}
    <p class="note">Rain can increase flood risk in susceptible areas. Stay alert to changing conditions.</p>`;
}

async function renderWhy(d) {
  $("#why-chips").innerHTML = d.risk.factors.length
    ? d.risk.factors.map((f, i) => `${i ? '<span class="muted">+</span>' : ""}<span class="pill red">${icon(/rain|°C/i.test(f) ? "rain" : /flood/i.test(f) ? "waves" : /landslide/i.test(f) ? "mountain" : /storm/i.test(f) ? "wind" : "info")} ${esc(f)}</span>`).join("")
    : `<span class="pill">No special hazard detected</span>`;
  const facts = d.evidence.map(e => e.text);
  const box = $("#why-text");
  try {
    const x = await api("/api/assist/explain", { method: "POST", body: { level: d.risk.label, facts, lang: LNG.lang() } });
    box.innerHTML = `${esc(x.text)}<small>This explanation uses the evidence above; it does not issue evacuation orders.</small>`;
  } catch {
    box.textContent = "This level combines hazard and rainfall inputs. It explains the evidence; it does not issue evacuation orders.";
  }
}

async function renderMap(d) {
  const l = d.location;
  if (!window.L) return;
  if (!kit) { kit = MapKit.create($("#mini-map"), { lat: l.lat, lon: l.lon, zoom: 14 }); kit.addHazard("flood"); kit.addHazard("boundary"); }
  kit.map.setView([l.lat, l.lon], 14);
  kit.setYou(l.lat, l.lon);
  try { const cs = await api("/api/centers"); kit.setCenters(cs, { recommended: d.center && d.center.id, labels: false }); } catch { /* pins are optional */ }
}

function classifyRain(mmPerHour) {
  const cls = [[0.1, "none", "No rain"], [2.5, "light", "Light rain"], [7.5, "moderate", "Moderate rain"], [15.0, "heavy", "Heavy rain"], [30.0, "intense", "Intense rain"], [Infinity, "torrential", "Torrential rain"]];
  return cls.find(c => mmPerHour < c[0]).slice(1);
}
async function fetchWeatherDirect(lat, lon) {
  const q = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: "auto", hourly: "precipitation",
    daily: "precipitation_sum,weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    past_days: 7, forecast_days: 8, current: "precipitation,temperature_2m",
  });
  const res = await fetch("https://api.open-meteo.com/v1/forecast?" + q, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("weather " + res.status);
  const data = await res.json();
  if (!data || data.error || !data.hourly || !data.daily) throw new Error("bad weather");
  const times = data.hourly.time || [];
  const mm = (data.hourly.precipitation || []).map(v => +v || 0);
  const nowIso = data.current && data.current.time ? data.current.time : times[times.length - 1];
  let last = 0; for (let i = 0; i < times.length; i++) { if (times[i] <= nowIso) last = i; else break; }
  const window = mm.slice(Math.max(0, last - 2), last + 1);
  const peak = window.length ? Math.max(...window) : 0;
  const [cls, label] = classifyRain(peak);
  const today = (nowIso || "").slice(0, 10);
  const daily = (data.daily.time || []).map((d, i) => ({
    date: d,
    mm: Math.round(((data.daily.precipitation_sum || [])[i] || 0) * 10) / 10,
    kind: d < today ? "past" : d === today ? "today" : "forecast",
    code: (data.daily.weather_code || [])[i],
    t_max: (data.daily.temperature_2m_max || [])[i] == null ? null : Math.round((data.daily.temperature_2m_max || [])[i]),
    t_min: (data.daily.temperature_2m_min || [])[i] == null ? null : Math.round((data.daily.temperature_2m_min || [])[i]),
    rain_chance: (data.daily.precipitation_probability_max || [])[i],
  }));
  return { rain: { class: cls, label }, temp_now: data.current && data.current.temperature_2m != null ? Math.round(data.current.temperature_2m) : null, daily };
}
let lastW = null;
async function loadWeather(lat, lon) {
  const redraw = w => { lastW = w; if (lastD) renderRain(lastD, w); };
  try { return (lastW = await api(`/api/weather?lat=${lat}&lon=${lon}`, { timeout: 20000, onUpdate: redraw })); }
  catch { try { return await fetchWeatherDirect(lat, lon); } catch { return null; } }
}

async function load() {
  const my = ++seq, l = LNG.loc();
  greet();
  $("#greet-sub").textContent = `Here's your risk snapshot for ${l.label}, and the next steps you can take.`;
  const weatherJob = loadWeather(l.lat, l.lon);   // in parallel; falls back to direct Open-Meteo if backend is unavailable
  let d;
  try { d = await api(`/api/overview?lat=${l.lat}&lon=${l.lon}`, { timeout: 30000, onUpdate: fresh => { if (my === seq) show(fresh, l, my, null); } }); }
  catch (e) {
    if (my !== seq) return;
    $("#risk").innerHTML = `<h2><span class="ib">${icon("wifiOff")}</span>Can't load your snapshot</h2><p>${esc(e.message)}</p><div class="acts"><button class="btn primary" id="retry">Try again</button><a class="btn dark" href="preparedness.html">Preparedness checklist</a></div>`;
    $("#retry").onclick = load; return;
  }
  if (my !== seq) return;
  show(d, l, my, weatherJob);
}
function show(d, l, my, weatherJob) {
  if (d.location.barangay && l.source !== "manual") {
    $("#greet-sub").textContent = `Here's your risk snapshot for ${d.location.label}, and the next steps you can take.`;
  }
  lastD = d; rainAt = Date.now(); renderRisk(d); renderRain(d); renderWhy(d); renderMap(d);
  if (weatherJob) weatherJob.then(w => { if (my === seq && w) renderRain(d, w); });
  else if (lastW) renderRain(d, lastW);
  if (d.center) $("#pick-center").textContent = `Best match now: ${d.center.name}, about ${Math.round(d.center.minutes)} min walk. Check before travelling.`;
  if (d.alert) { $("#official-text").textContent = `${d.alert.level_label || "Advisory"}: ${d.alert.title} (${d.alert.source})`; $("#official").href = "alerts.html#" + encodeURIComponent(d.alert.id); }
  if (window.LilikasAssist) LilikasAssist.setLocation(l.lat, l.lon, l.source !== "default");
}

$("#change-loc").onclick = e => { e.stopPropagation(); $("#loc-btn").click(); };
LNG.on("location", load);
LNG.on("lang", () => { greet(); load(); });
LNG.on("user", greet);
load();
// keep the rainfall card fresh: every hour while the page is open, and right away when you come back to the tab
// after more than an hour (browsers pause timers in background tabs). The backend asks Open-Meteo again when its
// copy is older than 10 minutes, so each refresh brings the latest numbers.
const RAIN_EVERY = 60 * 60 * 1000;
let rainAt = Date.now();
function refreshRain() {
  if (!lastD) return;
  const l = LNG.loc(), my = seq; rainAt = Date.now();
  loadWeather(l.lat, l.lon).then(w => { if (my === seq && w) renderRain(lastD, w); });
}
setInterval(() => { if (!document.hidden) refreshRain(); }, RAIN_EVERY);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - rainAt >= RAIN_EVERY) refreshRain(); });
})();
