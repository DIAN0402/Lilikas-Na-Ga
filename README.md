# Lilikas na ga? · Batangas City hazard map, alerts & evacuation

A location-based disaster preparedness, early-warning and evacuation assistance web app, built first for Batangas City.
Hazard map, evacuation-center capacity, best-route planner, earthquake/storm/rain alerts, a household preparedness
checklist and **Lilikas Assist**, an AI-assisted voice/text report panel.

The project is split into three independent parts: the API, the resident website, and a **separate staff admin
site**. The two websites share no pages or files; both talk only to the API, and the API checks every staff action.


```
Lilikas-Na-Ga/
├── backend/            Flask JSON API (Python) — no web pages
│   ├── app.py          entry point: CORS, health check, registers every module's routes
│   ├── settings.py     file locations + .env loader + allowed website origins
│   ├── ai_client.py    the AI model client (any OpenAI-compatible provider)
│   ├── assist.py       Lilikas Assist: guide picking, report drafting, explanations, citizen reports
│   ├── overview.py     the Overview risk snapshot (/api/overview)
│   ├── weather.py      rainfall outlook from Open-Meteo, free, no key (/api/weather)
│   ├── auth.py         optional resident accounts + saved preferences (stored in the database)
│   ├── staff.py        staff accounts, roles and log-ins for the admin site (separate from residents)
│   ├── admin_api.py    admin site data: overview numbers, residents per barangay, guide library edits
│   ├── db.py           the database: one SQLite file, tables created automatically
│   ├── hazard.py  batangas_risk.py  centers.py  routing.py  alerts.py  geo.py  build_layers.py
│   ├── data/           hazard maps (geo/), map layers (layers/), guides + starting centers (stores/), lilikas.db
│   ├── tests/          pytest suite (no network needed)
│   └── .env            local settings (optional, git-ignored)
└── frontend/           the website (plain HTML/CSS/JS, no build step)
    ├── index.html      public home        info.html        Overview/Map/Alerts/Preparedness info pages
    ├── login.html  signup.html
    ├── overview.html  map.html  alerts.html  preparedness.html
    ├── location.html  route.html  share.html  alert-preferences.html   consent / confirmation screens
    ├── methodology.html
    ├── assets/css      theme.css (design tokens), app.css, pages.css, public.css
    ├── assets/js       config.js (API address), core.js, shell.js, assist.js, mapkit.js, pages/*.js
    ├── assets/img      logo + photos exported from Figma
    ├── assets/vendor   Leaflet 1.9.4 (bundled, so maps work without a CDN)
    └── sw.js           offline support for the website's own files
admin/                  the STAFF admin site, its own website (plain HTML/CSS/JS, no build step)
    ├── login.html      staff log in (first run: set up the first city admin with the admin key)
    ├── index.html      Overview          reports.html   Lilikas Assist reports (verify, assign, notes)
    ├── alerts.html     publish alerts    centers.html   hazard map + evacuation centers
    ├── guides.html     guide library     staff.html     residents per barangay + staff accounts
    ├── settings.html   my account, system status, capacity simulator
    └── assets/         admin.css, config.js (API address), admin.js, pages/*.js, its own logo and Leaflet copy
```

The UI follows the Figma file **“Lilikas na Ga?”** (Raleway + Lora, maroon/red/navy palette, dark sidebar app shell).

## Run it

Easiest on a Mac: double-click `start.command`. It starts the API (5000), the resident site (5173) and the admin
site (5174). Or by hand, in three terminals:

**1. Backend API** — http://127.0.0.1:5000

```bash
cd backend
pip install -r requirements.txt
python app.py                   # prints the admin key and whether the AI is on
```

**2. Frontend website** — http://localhost:5173

```bash
cd frontend
python -m http.server 5173      # any static server works (VS Code Live Server, npx serve, nginx…)
```

Open http://localhost:5173. The website calls the API at the address in `frontend/assets/js/config.js`
(`API_BASE`, default `http://127.0.0.1:5000`). If you serve the website from a different address, add it to
`CORS_ORIGINS` in `backend/.env`. You can also point one browser at another API with `?api=http://host:port`.

**3. Admin site** — http://localhost:5174

```bash
cd admin
python -m http.server 5174
```

The first time, the admin site shows **Set up the first admin**: paste the admin key printed by the backend, then
create your city admin account. After that, staff log in with their own email and password, and a city admin adds
other staff in **Residents & staff**. Roles: City admin (everything), Alert officer (alerts and guides), Barangay
staff and Responder (reports and centers; Barangay staff can post alerts only if a city admin turns that on).
If the admin site runs at another address, add it to `ADMIN_ORIGINS` in `backend/.env`.

### Logo and photos
The logo and photos come from the Figma file. Put these files in `frontend/assets/img/`:
`lilikas-logo-horizontal.svg`, `lilikas-logo-stacked.svg`, `lilikas-hero-home.jpg`, `lilikas-hazard-flood.jpg`,
`lilikas-hazard-typhoon.jpg`, `lilikas-hazard-volcano.jpg`, `lilikas-auth-login.jpg`, `lilikas-auth-signup.jpg`.
Until they are there, a text logo badge and dark gradients are shown instead.

## Test it
```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
python -m pytest -q
```
Tests need no network, never write to `data/stores/`, and use a fresh temporary database (never `lilikas.db`).

## Lilikas Assist and the AI
`ai_client.py` talks to any OpenAI-compatible chat API. Set in `backend/.env`:

| Setting | Meaning |
|---|---|
| `AI_PROVIDER` | `nvidia` (default), `openai`, `groq`, `openrouter`, `anthropic`, `ollama` — picks the default address and model |
| `AI_API_KEY` | the provider's key (not needed for a local `ollama` / self-hosted server) |
| `AI_MODEL`, `AI_BASE_URL` | override the model or address |
| `ASSIST_AI=off` | rules only |

The old `NVIDIA_API_KEY` / `NIM_BASE_URL` / `NIM_MODEL` names still work.

What the AI may do, and the guard rails around it:
- **Order guides** from the fixed library in `data/stores/guides.json`. It never writes new steps. Unknown ids are dropped.
- **Fill in a report draft** from what the resident said (Filipino, English or Taglish). Every field is checked against fixed lists; emergency words are always caught by fixed rules.
- **Explain a risk level** in plain English or Filipino (`/api/assist/explain`). The text is rejected if it reads like an order or adds numbers that were not in the evidence.
- If the AI is off, has no key, or fails, simple rules do every job, so the app always works.

On the website, Assist also works with no signal: reports are kept in an on-device outbox and sent (once, thanks to a `client_id`) when the connection returns, and the guide library is cached for the “Do this now” cards.

## Evacuation plan PDF and SMS/email alerts
The Preparedness page has a **Download safety plan** button on the checklist card. The backend builds a two-page A4 plan on demand:
page 1 has the header, who the plan is for, the recommended evacuation center (walk / distance / spaces left)
and a map that looks like the hazard map page (OpenStreetMap streets, the city's flood/landslide shading, the
dashed boundary, faults, the walking route with the alternatives, the same start / evacuation-center pins and
labels, plus an in-map legend with a scale bar and a north arrow); page 2 has the household checklist, why this
center, emergency numbers, what to do if the center cannot be reached, and notes lines.
Tiles are downloaded from `tile.openstreetmap.org` with a contactable User-Agent and cached under
`backend/data/tiles` (git-ignored), so a place is fetched once; if the network is unavailable the plan still
downloads with the hazard layers on a plain background.

Residents can save contacts for **SMS or email** alerts on **Alerts -> Set up alert contacts**
(`alert-preferences.html`). Only two kinds of feed items are ever sent:

- an official evacuation order (`evac_order`), or
- a local-government advisory (category `local`, or a rain/flood post whose source names a local government unit).

Earthquake, storm and PAGASA rain-forecast items stay on the Alerts page and are never sent by SMS/email.
Earthquakes are only stored and shown when they can matter in Batangas City: magnitude 1.0+ within 30 km of
the city boundary, or magnitude 4.0+ within 100 km. Smaller or farther quakes are discarded, so the alerts
table cannot fill up with events from the rest of the country.
Delivery is deduplicated per alert/contact/channel; a failed send is retried up to three times in six hours.
A contact only receives alerts posted after they were saved, so adding a contact never sends a backlog of older
alerts (and never spends SMS quota on them).
The background check runs every `ALERT_DISPATCH_INTERVAL` seconds (default 60) when the backend is started with
`python app.py`.

To turn delivery on, add one of these groups to `backend/.env`, then restart:

| Channel | Settings |
|---|---|
| Email (SMTP) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (Gmail needs an App Password) |
| SMS webhook | `SMS_WEBHOOK_URL` and optional `SMS_WEBHOOK_TOKEN`; the backend POSTs JSON `{to, to_e164, message}` |
| SMS via textbee | `TEXTBEE_API_KEY` (free plan: 50 SMS/day, 300/month); optional `TEXTBEE_DEVICE_ID`, `TEXTBEE_BASE_URL`. Open source; sends through an Android phone's own SIM |
| SMS via Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` |

`GET /api/alert-delivery/status` shows which channels are ready without exposing any secret. Until a channel is
configured, the contact form still saves contacts and the test button explains what is missing.

### textbee free plan (SMS without a carrier contract)

1. Register at <https://app.textbee.dev/register> (no credit card) and install the textbee app on an Android phone.
2. Pair the phone with the account, then copy the API key from the dashboard.
3. Put `TEXTBEE_API_KEY=<key>` in `backend/.env` and restart the backend.
4. On **Alerts -> Set up alert contacts**, add an SMS contact and press **Send test** to check it.

Every alert goes to the mobile numbers saved in the `alert_contacts` table (the backend converts `09xxxxxxxxx`
to `+639xxxxxxxxx` for textbee). The free plan allows one paired phone, 50 SMS per day and 300 per month; if the
limit runs out, sends fail with a clear message and resume after the reset. `TEXTBEE_DEVICE_ID` picks a phone when
the account has more than one.

## API
| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Backend, AI and alert-feed status |
| `GET /api/overview?lat&lon` | Risk level, rainfall (3 h + 7-day history/forecast), evacuation order, top alert, picked guides |
| `GET /api/weather?lat&lon` | Rain class now (No rain → Torrential), heaviest recent hour, next-24 h total, 7 days back + 7 ahead (Open-Meteo model data, not official PAGASA warnings) |
| `GET /api/assess?lat&lon[&hazards=flood,landslide,fault]` | Hazard levels at a point |
| `GET /api/locate?q=` | Place name or `"lat, lon"` to coordinates |
| `GET /api/centers` | Centers with live numbers and hazard suitability |
| `GET /api/route?lat&lon[&mode=walking\|driving][&to=<id>][&need=Water,Toilets]` | Best center and road route |
| `GET /api/feed` | All alerts (earthquake, storm, staff) plus feed status |
| `GET /api/assist/context?lat&lon`, `GET /api/assist/guides` | Situation and safety guides |
| `POST /api/assist/draft-report`, `POST /api/assist/report`, `POST /api/assist/explain` | Draft, submit, explain |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PUT /api/me/preferences` | Optional accounts (Bearer token) |
| `GET /layers/<name>.json` | Light map layers for the website |
| `GET /api/staff/setup`, `POST /api/staff/setup`, `POST /api/staff/login`, `POST /api/staff/logout`, `GET /api/staff/me`, `POST /api/staff/password` | Staff log-in for the admin site (header `X-Staff-Token`) |
| Staff (header `X-Staff-Token`): `GET /api/admin/overview`, `GET /api/admin/city-risk`, `GET /api/admin/residents`, `GET /api/admin/reach`, `GET /api/admin/barangays` | Admin site numbers (residents only as counts) |
| Staff: `GET /api/admin/reports`, `POST /api/admin/reports/<id>` (status, assigned_to, note) | Report queue |
| Staff: `GET /api/admin/alerts`, `POST /api/admin/alerts`, `POST /api/admin/alerts/<id>/end`, `DELETE /api/admin/alerts/<id>` | Alerts (posting needs the Post alerts permission) |
| Staff: `POST /api/centers/<id>`, `POST /api/admin/centers`, `DELETE /api/centers/<id>`, `POST /api/sim` | Evacuation centers |
| Staff: `GET/POST /api/admin/guides`, `PUT/DELETE /api/admin/guides/<id>` | Guide library (Alert officer or City admin) |
| Staff: `GET /api/admin/staff`, `POST /api/admin/staff`, `PUT /api/admin/staff/<id>` | Staff accounts (changes need City admin) |
| `X-Admin-Key: <admin key>` | Backup for scripts and tests; acts as a city admin |
| `GET /api/plan.pdf?lat&lon&label[&checklist=id,id]` | Two-page evacuation plan PDF (map, route, checklist, emergency numbers); the checklist of a signed-in account is used unless ids are passed |
| `GET /api/alert-delivery/status` | Which SMS/email channels are configured (no secrets) |
| `GET/POST /api/me/alert-contacts`, `DELETE /api/me/alert-contacts/<id>`, `POST /api/me/alert-contacts/<id>/test` | Manage the signed-in resident's alert contacts |
| `GET /api/me/alert-deliveries` | Recent automated SMS/email attempts for the signed-in resident |

## Database
Same tables, two ways to run them:

- **Neon (shared, online PostgreSQL)** — used when `DATABASE_URL` is set in `backend/.env`. Everyone on the team and
  the live site see the same accounts, reports, alerts and centers. Get the address from the Neon console:
  project **lilikas-na-ga** → **Connect** → copy the connection string, then add one line to `backend/.env`:
  `DATABASE_URL=postgresql://…` (it contains a password: **never** put it in GitHub, the README or `.env.example`;
  send it to teammates privately).
- **SQLite (local file)** — used when `DATABASE_URL` is not set: `backend/data/lilikas.db`, created automatically.
  Handy for working offline. Tests always use a fresh temporary SQLite file, never Neon or `lilikas.db`.

The backend's first line on start says which one it is using (`Database: Neon / PostgreSQL at …` or
`Database: SQLite file …`), and `/api/health` shows `"database": "postgresql"` or `"sqlite"`.

| Table | What it holds |
|---|---|
| `users` | Accounts: name, email or mobile number, password **hash** (never the password), saved preferences |
| `sessions` | Sign-ins (only a hash of each token is stored) |
| `reports` | Reports sent through Lilikas Assist |
| `alerts` | Earthquake alerts picked up and alerts posted by staff |
| `centers` | Evacuation centers with their latest numbers |
| `staff` | Admin site accounts: email, name, role, barangay, can post alerts, password **hash** |
| `staff_sessions` | Staff log-ins (only a hash of each token) |
| `guide_edits` | Guide library changes made on the admin site (laid over `data/stores/guides.json`) |
| `alert_contacts` | Saved SMS/email recipients per account (normalised address, channel, consent time) |
| `alert_deliveries` | One row per automated send attempt: alert, contact, channel, sent/failed, error detail |

- **First run on an empty database:** the starting centers in `data/stores/evacuation_centers.json` are copied in.
  Old `data/stores/reports.json` / `alerts.json` files, if any, are imported once (the files stay as a backup).
- **Personal data:** names, numbers, locations and health details. `lilikas.db` is git-ignored; keep the Neon
  password private, and give the Neon project only to people who need it.
- **Look inside:** Neon console → **Tables**; for SQLite, Android Studio's Database tool window or DB Browser for SQLite.
- **Start over (SQLite):** stop the backend and delete `backend/data/lilikas.db` (plus `-wal` / `-shm` next to it).
- All SQL is in `db.py` and small store functions in `auth.py`, `assist.py`, `alerts.py` and `centers.py`.

## How things work
See `frontend/methodology.html` (also linked in the app footer) for the hazard tiers, the Overview risk rule, the
route scoring, the alert sources and the privacy notes.

## Not done yet / before real use
- **Database care.** Neon's free plan has limits (storage, compute hours). Before real use: backups, a plan to delete old reports, and separate Neon branches for testing vs. the live site.
- Google / Facebook / Mobile OTP sign-in and password reset need those services; the buttons say so.
- Guides in `guides.json` are draft advice. Have the CDRRMO review them and mark them Verified in the admin site's Guide library.
- Evacuation centers are **sample data** and capacity is simulated (`centers.py`).
- Reports contain location and health details: add a consent notice, limit who can read them, delete old ones.
- Staff log in with their own accounts. Keep the admin key secret (it can create the first admin), and use HTTPS for anything public.
- SMS/email delivery needs real SMTP, SMS-gateway, textbee or Twilio credentials in `backend/.env`; without them the app saves contacts but reports the channel as not set up.
- Hazard results, routes and alerts are planning aids, not official advisories.
